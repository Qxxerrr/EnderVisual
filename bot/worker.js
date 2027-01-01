// Бот ключів ModulVisual. Працює на безкоштовному Cloudflare Workers, ключі лежать у базі D1.
// Токен бота сюди не пишемо: він лежить у секреті BOT_TOKEN.
const PLANS = {
  month: { name: 'На месяц', price: '95 ₴', days: 30 },
  quarter: { name: 'На 3 месяца', price: '266 ₴', days: 90 },
  lifetime: { name: 'Навсегда', price: '650 ₴', days: null }
};
const DAY = 86400000, PAGE = 8, ABC = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const page = (html, status = 200) => new Response('<!doctype html><html lang="uk"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>ModulVisual: бот ключів</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#000;color:#eee;font:17px/1.5 system-ui}main{max-width:430px;padding:28px}h1{font-size:26px;margin:0 0 12px}a.b{display:block;margin-top:22px;padding:16px;border-radius:14px;background:#fff;color:#000;text-align:center;text-decoration:none;font-weight:600}</style><main>' + html + '</main></html>', { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const date = (ms) => new Date(ms).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Berlin' });
const random = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => ABC[b % 32]).join('');
const newKey = () => 'MV-' + random(16).match(/.{4}/g).join('-');

async function hookSecret(token) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token + ':modul-hook'));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

let ready = false;
async function tables(db) {
  if (ready) return;
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS meta (name TEXT PRIMARY KEY, value TEXT)'),
    db.prepare('CREATE TABLE IF NOT EXISTS keys (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE, plan TEXT, days INTEGER, created INTEGER, buyer INTEGER, who TEXT, device TEXT, started INTEGER, until INTEGER, off INTEGER DEFAULT 0)'),
    db.prepare('CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, buyer INTEGER, who TEXT, plan TEXT, state TEXT, created INTEGER)')
  ]);
  ready = true;
}
const meta = async (db, name) => (await db.prepare('SELECT value FROM meta WHERE name=?').bind(name).first())?.value ?? null;

async function tg(env, method, body) {
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
}
const say = (env, chat, text, rows) => tg(env, 'sendMessage', { chat_id: chat, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...(rows ? { reply_markup: { inline_keyboard: rows } } : {}) });
const btn = (text, data) => ({ text, callback_data: data });

// ---------- Ключі для лаунчера ----------

const live = (k) => !k.off && k.started !== null && (k.until === null || k.until > Date.now());

async function launcher(req, db, action) {
  let b;
  try { b = await req.json(); } catch (_) { return json({ ok: false, error: 'Неверный запрос' }, 400); }
  const code = String(b?.key || '').toUpperCase().replace(/[^A-Z0-9-]/g, ''), device = String(b?.device || '');
  if (!/^MV(-[A-Z0-9]{4}){4}$/.test(code) || !/^[a-f0-9]{64}$/.test(device)) return json({ ok: false, error: 'Такого ключа нет. Проверь, что он скопирован целиком' }, 400);
  let k = await db.prepare('SELECT * FROM keys WHERE code=?').bind(code).first();
  if (!k) return json({ ok: false, error: 'Такого ключа нет. Проверь, что он скопирован целиком' }, 404);
  if (k.off) return json({ ok: false, error: 'Этот ключ отключён' }, 403);
  if (k.device === null && action === 'activate') {
    const now = Date.now();
    let until = k.until;
    if (k.started === null) {
      // новий ключ додається до строку, який ще не минув на цьому комп'ютері
      const old = k.days === null ? null : await db.prepare('SELECT MAX(until) AS until FROM keys WHERE device=? AND off=0').bind(device).first();
      until = k.days === null ? null : Math.max(now, old?.until || 0) + k.days * DAY;
    }
    await db.prepare('UPDATE keys SET device=?, started=COALESCE(started,?), until=? WHERE id=? AND device IS NULL').bind(device, now, until, k.id).run();
    k = await db.prepare('SELECT * FROM keys WHERE id=?').bind(k.id).first();
  }
  if (k.device !== device) return json({ ok: false, error: k.device === null ? 'Ключ нужно активировать заново' : 'Ключ уже работает на другом компьютере. Напиши продавцу, он перенесёт' }, 403);
  return json({ ok: true, plan: k.plan, until: k.until, active: live(k) });
}

// ---------- Бот ----------

const state = (k) => k.off ? '⛔️ отключён' : k.started === null ? '🆕 не активирован' : k.until === null ? '✅ навсегда' : k.until > Date.now() ? '✅ до ' + date(k.until) : '⌛️ закончился ' + date(k.until);
const planRows = (prefix) => Object.entries(PLANS).map(([id, p]) => [btn(`${p.name} · ${p.price}`, `${prefix}:${id}`)]);

async function makeKey(db, plan, buyer, who) {
  const code = newKey();
  await db.prepare('INSERT INTO keys (code, plan, days, created, buyer, who) VALUES (?,?,?,?,?,?)').bind(code, plan, PLANS[plan].days, Date.now(), buyer, who).run();
  return code;
}
const howTo = 'Открой лаунчер ModulVisual → «Активировать ключ» и вставь его. Срок начнётся с этой минуты. Ключ работает на одном компьютере.';

const ownerMenu = (env, chat) => say(env, chat, '<b>Ключи ModulVisual</b>\n\nЗаявки покупателей приходят сюда сами. Здесь можно сделать ключ вручную.', [...Object.entries(PLANS).map(([id, p]) => [btn('➕ Ключ: ' + p.name.toLowerCase(), 'new:' + id)]), [btn('📋 Все ключи', 'list:0'), btn('📨 Заявки', 'orders')]]);
const buyerMenu = (env, chat) => say(env, chat, '<b>ModulVisual</b>\n\nВыбери тариф. Мы ответим, как оплатить, а ключ придёт сюда.', [...planRows('buy'), [btn('🔑 Мои ключи', 'mine')]]);

async function keyCard(env, db, chat, id) {
  const k = await db.prepare('SELECT * FROM keys WHERE id=?').bind(id).first();
  if (!k) return say(env, chat, 'Ключа больше нет');
  const rows = [];
  if (k.device) rows.push([btn('💻 Отвязать от компьютера', 'free:' + id)]);
  rows.push([k.off ? btn('✅ Включить', 'on:' + id) : btn('⛔️ Отключить', 'off:' + id)], [btn('← К списку', 'list:0')]);
  return say(env, chat, `<code>${k.code}</code>\n${PLANS[k.plan].name}, ${state(k)}\nКому: ${esc(k.who || 'сделан вручную')}\nСоздан: ${date(k.created)}`, rows);
}

const orderText = (o) => `📨 <b>Заявка №${o.id}</b>\n${PLANS[o.plan].name}, ${PLANS[o.plan].price}\nОт: <a href="tg://user?id=${o.buyer}">${esc(o.who)}</a>\n\nНапиши покупателю, как оплатить. Нажимай «Выдать», только когда деньги уже пришли.`;
const orderRows = (o) => [[btn('✅ Выдать ключ', 'give:' + o.id)], [btn('✖️ Отклонить', 'deny:' + o.id)]];

async function order(env, db, from, owner, plan) {
  if (!owner) return say(env, from.id, 'Бот ещё настраивается. Загляни чуть позже.');
  const open = await db.prepare("SELECT * FROM orders WHERE buyer=? AND state='new'").bind(from.id).first();
  if (open) return say(env, from.id, `Твоя заявка №${open.id} (${PLANS[open.plan].name.toLowerCase()}) уже у нас. Ответим здесь, в Telegram.`, [[btn('Отменить заявку', 'undo:' + open.id)]]);
  const who = [from.first_name, from.last_name].filter(Boolean).join(' ').slice(0, 60) + (from.username ? ` @${from.username}` : '');
  const o = await db.prepare("INSERT INTO orders (buyer, who, plan, state, created) VALUES (?,?,?,'new',?) RETURNING *").bind(from.id, who, plan, Date.now()).first();
  await say(env, owner, orderText(o), orderRows(o));
  return say(env, from.id, `Заявка №${o.id}: <b>${PLANS[plan].name}, ${PLANS[plan].price}</b>.\n\nСкоро напишем тебе, как оплатить. Ключ придёт в этот чат.` + (from.username ? '' : '\n\nУ тебя нет имени пользователя (@ник) в Telegram. Добавь его в настройках, чтобы мы точно смогли написать.'), [[btn('Отменить заявку', 'undo:' + o.id)]]);
}

async function message(env, db, m) {
  if (m.chat?.type !== 'private' || !m.from) return;
  const chat = m.chat.id, text = (m.text || '').trim(), arg = text.match(/^\/start\s+(\S+)/)?.[1] || '';
  let owner = Number(await meta(db, 'owner')) || 0;
  if (!owner && arg.startsWith('own_') && arg === 'own_' + await meta(db, 'code')) {
    await db.prepare("INSERT OR IGNORE INTO meta (name, value) VALUES ('owner', ?)").bind(String(m.from.id)).run();
    owner = Number(await meta(db, 'owner'));
    if (owner === m.from.id) await say(env, chat, '👑 Готово, ты владелец бота. Ключи можешь выдавать только ты.');
  }
  if (m.from.id === owner) {
    const code = text.toUpperCase().match(/MV(-[A-Z0-9]{4}){4}/)?.[0];
    if (code) {
      const k = await db.prepare('SELECT id FROM keys WHERE code=?').bind(code).first();
      return k ? keyCard(env, db, chat, k.id) : say(env, chat, 'Такого ключа нет');
    }
    return ownerMenu(env, chat);
  }
  return PLANS[arg] ? order(env, db, m.from, owner, arg) : buyerMenu(env, chat);
}

async function press(env, db, q) {
  const chat = q.message?.chat?.id, [what, arg] = String(q.data || '').split(':'), me = q.from.id, owner = Number(await meta(db, 'owner')) || 0;
  await tg(env, 'answerCallbackQuery', { callback_query_id: q.id });
  if (!chat || chat !== me) return;
  const done = (text) => tg(env, 'editMessageText', { chat_id: chat, message_id: q.message.message_id, text, parse_mode: 'HTML' });

  if (what === 'buy' && PLANS[arg]) return order(env, db, q.from, owner, arg);
  if (what === 'undo') {
    const o = await db.prepare("UPDATE orders SET state='undone' WHERE id=? AND buyer=? AND state='new' RETURNING *").bind(Number(arg), me).first();
    if (!o) return;
    await done(`Заявка №${o.id} отменена.`);
    return say(env, owner, `Покупатель отменил заявку №${o.id}.`);
  }
  if (what === 'mine') {
    const { results } = await db.prepare('SELECT * FROM keys WHERE buyer=? ORDER BY id DESC LIMIT 10').bind(me).all();
    return say(env, chat, results.length ? results.map((k) => `<code>${k.code}</code>\n${PLANS[k.plan].name}, ${state(k)}`).join('\n\n') : 'Ключей пока нет.');
  }

  // далі лише власник
  if (me !== owner) return;
  if (what === 'new' && PLANS[arg]) return say(env, chat, `🔑 ${PLANS[arg].name}:\n\n<code>${await makeKey(db, arg, null, null)}</code>\n\nНажми на ключ, чтобы скопировать.`);
  if (what === 'give') {
    const o = await db.prepare("UPDATE orders SET state='done' WHERE id=? AND state='new' RETURNING *").bind(Number(arg)).first();
    if (!o) return say(env, chat, 'Эта заявка уже закрыта');
    const code = await makeKey(db, o.plan, o.buyer, o.who);
    const sent = await say(env, o.buyer, `🎉 Оплата пришла, спасибо!\n\nТвой ключ (${PLANS[o.plan].name.toLowerCase()}):\n<code>${code}</code>\n\n${howTo}`);
    return done(`✅ Заявка №${o.id}: ${esc(o.who)}\n${PLANS[o.plan].name}\n<code>${code}</code>` + (sent.ok ? '\nКлюч отправлен покупателю.' : '\n⚠️ Покупатель заблокировал бота. Отправь ему ключ сам.'));
  }
  if (what === 'deny') {
    const o = await db.prepare("UPDATE orders SET state='denied' WHERE id=? AND state='new' RETURNING *").bind(Number(arg)).first();
    if (!o) return say(env, chat, 'Эта заявка уже закрыта');
    await say(env, o.buyer, `Заявка №${o.id} закрыта. Если это ошибка, оформи её ещё раз: /start`);
    return done(`✖️ Заявка №${o.id} отклонена: ${esc(o.who)}`);
  }
  if (what === 'orders') {
    const { results } = await db.prepare("SELECT * FROM orders WHERE state='new' ORDER BY id LIMIT 10").all();
    if (!results.length) return say(env, chat, 'Новых заявок нет.');
    for (const o of results) await say(env, chat, orderText(o), orderRows(o));
    return;
  }
  if (what === 'list') {
    const from = Math.max(0, Number(arg) || 0), { results } = await db.prepare('SELECT * FROM keys ORDER BY id DESC LIMIT ? OFFSET ?').bind(PAGE + 1, from).all();
    if (!results.length) return say(env, chat, 'Ключей пока нет.');
    const rows = results.slice(0, PAGE).map((k) => [btn(`…${k.code.slice(-4)} · ${state(k)}${k.who ? ' · ' + k.who.slice(0, 16) : ''}`, 'key:' + k.id)]), move = [];
    if (from) move.push(btn('← Новее', 'list:' + Math.max(0, from - PAGE)));
    if (results.length > PAGE) move.push(btn('Старше →', 'list:' + (from + PAGE)));
    if (move.length) rows.push(move);
    return say(env, chat, '📋 Ключи. Нажми на ключ или пришли его сюда целиком.', rows);
  }
  const id = Number(arg);
  if (what === 'off' || what === 'on') await db.prepare('UPDATE keys SET off=? WHERE id=?').bind(what === 'off' ? 1 : 0, id).run();
  if (what === 'free') await db.prepare('UPDATE keys SET device=NULL WHERE id=?').bind(id).run();
  if (['key', 'off', 'on', 'free'].includes(what)) return keyCard(env, db, chat, id);
}

// ---------- Вхід ----------

async function setup(env, db, origin) {
  const me = await tg(env, 'getMe', {});
  if (!me.ok) return page('<h1>Токен не підходить</h1><p>Скопіюй його з @BotFather ще раз і заміни в Cloudflare: Settings → Variables and Secrets → BOT_TOKEN.</p>', 500);
  const hook = await tg(env, 'setWebhook', { url: origin + '/telegram', secret_token: await hookSecret(env.BOT_TOKEN), allowed_updates: ['message', 'callback_query'] });
  if (!hook.ok) return page('<h1>Telegram не прийняв адресу</h1><p>' + esc(hook.description) + '</p>', 500);
  if (await meta(db, 'owner')) return page(`<h1>Бот працює</h1><p>@${esc(me.result.username)} підключений, власник уже є.</p>`);
  await db.prepare("INSERT OR IGNORE INTO meta (name, value) VALUES ('code', ?)").bind(random(20)).run();
  return page(`<h1>Майже готово</h1><p>Бот @${esc(me.result.username)} підключений. Натисни кнопку, а в Telegram натисни «Запустити». Так бот запам'ятає, що власник саме ти.</p><p>Цю сторінку нікому не показуй, поки не натиснеш.</p><a class="b" href="https://t.me/${esc(me.result.username)}?start=own_${await meta(db, 'code')}">Стати власником</a>`);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url), at = req.method + ' ' + url.pathname;
    if (!env.DB) return page('<h1>Немає бази</h1><p>У налаштуваннях Cloudflare додай D1 з назвою DB.</p>', 500);
    if (!env.BOT_TOKEN) return page('<h1>Немає токена</h1><p>У Cloudflare додай секрет BOT_TOKEN: Settings → Variables and Secrets.</p>', 500);
    await tables(env.DB);
    if (at === 'POST /activate' || at === 'POST /check') return launcher(req, env.DB, url.pathname.slice(1));
    if (at === 'GET /setup') return setup(env, env.DB, url.origin);
    if (at === 'POST /telegram') {
      if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== await hookSecret(env.BOT_TOKEN)) return new Response('no', { status: 403 });
      const u = await req.json();
      const job = (u.callback_query ? press(env, env.DB, u.callback_query) : u.message ? message(env, env.DB, u.message) : Promise.resolve()).catch((e) => console.error(e.stack || e));
      ctx.waitUntil(job);
      await job;
      return new Response('ok');
    }
    return url.pathname === '/' ? page('<h1>ModulVisual</h1><p>Бот ключів працює.</p>') : new Response('404', { status: 404 });
  }
};
