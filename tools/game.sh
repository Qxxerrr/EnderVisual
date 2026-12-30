# Знімки екранів лаунчера з віртуального телефона (розмір як у Galaxy S26).
P=ua.endervisual.launcher.debug
mkdir -p look
shot() { sleep "${2:-3}"; adb exec-out screencap -p > "look/$1.png"; }
tap() {
  adb shell uiautomator dump /sdcard/u.xml > /dev/null 2>&1
  adb pull /sdcard/u.xml "look/$1.xml" > /dev/null 2>&1
  xy=$(python3 - "$1" "$2" <<'P'
import re,sys
s=open(f'look/{sys.argv[1]}.xml',encoding='utf8').read()
m=re.search(r'(?:resource-id="[^"]*/%s"|text="%s")[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"'%(sys.argv[2],sys.argv[2]),s)
print((int(m[1])+int(m[3]))//2,(int(m[2])+int(m[4]))//2) if m else print('')
P
)
  echo "$1 $2 -> $xy"; [ -n "$xy" ] && adb shell input tap $xy
}
turn() { adb shell cmd window user-rotation lock $1; }
# Запускає саму гру: локальний тестовий гравець, новий світ, знімки землі.
D=/sdcard/Android/data/$P/files
turn 0
adb shell settings put global hide_error_dialogs 1
adb shell settings put secure immersive_mode_confirmations confirmed
adb install -g app_mojo/build/outputs/apk/full/debug/*.apk
adb shell cmd locale set-app-locales $P --locales ru-RU || true
adb logcat -c; adb logcat > look/all.txt &
adb shell monkey -p $P -c android.intent.category.LAUNCHER 1
sleep 75
adb shell am force-stop $P
adb shell "run-as $P sh -c 'sed -i \"s#</map>#<int name=\\\"resolutionRatio\\\" value=\\\"100\\\" /><string name=\\\"renderer\\\">$EV_RENDERER</string></map>#\" shared_prefs/${P}_preferences.xml; cat shared_prefs/${P}_preferences.xml'" > look/prefs.txt 2>&1
G=$(adb shell "ls -d $D/instances/EnderVisual*" | tr -d '\r')
adb pull "$G/config/nustr.json" nustr.json
python3 - <<'PY'
import json,os
j=json.load(open('nustr.json')); m=j['modules']
for k in os.environ.get('EV_MODULES','').split(): m.setdefault(k,{})['enabled']=True
if 'hitRange' in m: m.setdefault('cosmetics',{})['customModelsEnabled']=True
if 'peak' in m: m['peak']['style']='aurora'
json.dump(j,open('nustr.json','w'))
PY
adb push nustr.json "$G/config/nustr.json"
for x in $EV_MODS; do
  u=$(curl -sG "https://api.modrinth.com/v2/project/$x/version" --data-urlencode 'loaders=["fabric"]' --data-urlencode 'game_versions=["1.21.4"]' | python3 -c "import json,sys;print(json.load(sys.stdin)[0]['files'][0]['url'])")
  curl -sLo "$x.jar" "$u"; adb push "$x.jar" "$G/mods/$x.jar"
done
adb shell monkey -p $P -c android.intent.category.LAUNCHER 1; sleep 12
tap 01 button_local_authentication; sleep 3
tap 02 login_edit_email; adb shell input text EnderTest; adb shell input keyevent 111; sleep 2
tap 03 login_button; shot 03-home 6
tap 04 play_button
for i in $(seq 1 14); do sleep 20; adb exec-out screencap -p > look/10-load.png; adb logcat -d | grep -q "Sound engine started" && break; done
shot 11-menu 30
taps() { adb shell input tap $1 $2; sleep "$3"; }
size=$(python3 -c "from struct import unpack;d=open('look/11-menu.png','rb').read(24);print(*unpack('>II',d[16:24]))"); echo "size $size"
# значок «Одиночная игра» і «Создать новый мир» у частках екрана
W=${size% *}; H=${size#* }
taps $((W*342/1000)) $((H*889/1000)) 12; shot 12-single 1
# двічі режим гри: виживання -> хардкор -> творчість, тоді дозволені команди
taps $((W*50/100)) $((H*345/1000)) 1; taps $((W*50/100)) $((H*345/1000)) 1; shot 12-mode 1
taps $((W*39/100)) $((H*94/100)) 75; shot 13-world 1
say() { adb shell input keyevent 48; sleep 2; adb shell input text "$1"; sleep 1; adb shell input keyevent 66; sleep 5; }
adb shell input swipe $((W*70/100)) $((H*40/100)) $((W*70/100)) $((H*75/100)) 800; shot 14-ground 4
adb shell input swipe $((W*70/100)) $((H*70/100)) $((W*70/100)) $((H*52/100)) 600; sleep 2
taps 580 70 4; shot 15-back 1
taps 580 70 4; shot 16-front 1
G=$(adb shell "ls -d $D/instances/EnderVisual*" | tr -d '\r')
adb pull "$G/logs/latest.log" look/latest.log; adb pull "$G/options.txt" look/options.txt; adb pull "$D/latestlog.txt" look/latestlog.txt
grep -iE "gl4es|ltw|OpenGL|FATAL|AndroidRuntime|nustr|shader" look/all.txt | tail -400 > look/gl.txt; rm -f look/all.txt
