package git.artdeell.mojo.ender;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Log;

import org.apache.commons.io.IOUtils;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.zip.ZipFile;

import git.artdeell.mojo.MojoApplication;
import git.artdeell.mojo.Tools;
import git.artdeell.mojo.extra.ExtraConstants;
import git.artdeell.mojo.extra.ExtraCore;
import git.artdeell.mojo.instances.Instance;
import git.artdeell.mojo.instances.Instances;
import git.artdeell.mojo.prefs.LauncherPreferences;
import git.artdeell.mojo.utils.FileUtils;
import git.artdeell.mojo.utils.ZipUtils;

/**
 * Збірка EnderVisual лежить просто в APK і ставиться без інтернету: профіль Fabric, мод, налаштування.
 * Порожнього Minecraft без мода лаунчер сам не створює.
 */
public class EnderPack {
    private static final String NAME = "EnderVisual";
    private static final String KEY = "enderPack";
    private static final Object LOCK = new Object();
    private static volatile boolean sRunning = false;

    /** Чи ще ставиться збірка: грати зарано. */
    public static boolean isRunning() {
        return sRunning;
    }

    public static void ensure(Context context) {
        if(sRunning) return;
        sRunning = true;
        Context app = context.getApplicationContext();
        MojoApplication.sExecutorService.execute(() -> {
            try {
                install(app);
                addF3(app);
            } catch (Exception e) {
                Log.e(NAME, "Pack installation failed", e);
                Tools.showErrorRemote(e);
            } finally {
                sRunning = false;
            }
        });
    }

    public static void install(Context app) throws IOException {
        synchronized (LOCK) {
            String version;
            try (InputStream in = app.getAssets().open("endervisual.txt")) {
                version = IOUtils.toString(in, "UTF-8").trim();
            }
            Instance instance = find();
            boolean ready = instance != null && Tools.isValidString(instance.versionId);
            if(ready) Instances.setSelectedInstance(instance); // вибору версій немає, завжди наша збірка
            if(ready && version.equals(LauncherPreferences.DEFAULT_PREF.getString(KEY, ""))) return;

            String loader = loader(app);
            File pack = new File(Tools.DIR_CACHE, "endervisual.mrpack");
            Tools.copyAssetFile(app.getAssets(), "endervisual.mrpack", pack, true);
            // після перерваного встановлення збірка є, але без версії: ставимо в неї все заново
            boolean fresh = instance == null;
            if(fresh) instance = Instances.createInstance(i -> i.name = NAME, NAME);
            try (ZipFile zip = new ZipFile(pack)) {
                if(ready) {
                    // мод оновлюємо, а налаштування гравця не чіпаємо
                    ZipUtils.zipExtract(zip, "overrides/mods/", new File(instance.getGameDirectory(), "mods"));
                } else {
                    ZipUtils.zipExtract(zip, "overrides/", instance.getGameDirectory());
                    instance.versionId = loader;
                    instance.write();
                    icon(app, instance);
                    Instances.setSelectedInstance(instance);
                }
            } catch (IOException e) {
                if(fresh) Instances.removeInstance(instance);
                throw e;
            }
            if(!pack.delete()) Log.i(NAME, "Pack is still in the cache");
            LauncherPreferences.DEFAULT_PREF.edit().putString(KEY, version).apply();
            ExtraCore.setValue(ExtraConstants.REFRESH_VERSION_SPINNER, null);
        }
    }

    /** Кнопка F3 (координати, день) у вже збереженому керуванні гравця. Решту кнопок не чіпаємо. */
    private static void addF3(Context app) {
        if(LauncherPreferences.DEFAULT_PREF.getBoolean("enderF3", false)) return;
        File file = new File(LauncherPreferences.PREF_DEFAULTCTRL_PATH);
        if(!file.isFile()) return;
        try (InputStream in = app.getAssets().open("ender_f3.json")) {
            JSONObject layout = new JSONObject(Tools.read(file.getAbsolutePath()));
            JSONArray buttons = layout.getJSONArray("mControlDataList");
            boolean has = false;
            for(int i = 0; i < buttons.length(); i++) {
                JSONArray keys = buttons.getJSONObject(i).optJSONArray("keycodes");
                for(int k = 0; keys != null && k < keys.length(); k++) has |= keys.optInt(k) == 292;
            }
            if(!has) {
                buttons.put(new JSONObject(IOUtils.toString(in, "UTF-8")));
                Tools.write(file, layout.toString());
            }
            LauncherPreferences.DEFAULT_PREF.edit().putBoolean("enderF3", true).apply();
        } catch (IOException | JSONException e) {
            Log.w(NAME, "Can't add the F3 button", e);
        }
    }

    /** Профіль Fabric з APK, щоб не чекати на його сайт. @return назва версії */
    private static String loader(Context app) throws IOException {
        String json;
        try (InputStream in = app.getAssets().open("fabric.json")) {
            json = IOUtils.toString(in, "UTF-8");
        }
        try {
            String id = new JSONObject(json).getString("id");
            File dir = new File(Tools.DIR_HOME_VERSION, id);
            FileUtils.ensureDirectory(dir);
            File file = new File(dir, id + ".json");
            if(!file.exists()) Tools.write(file, json);
            return id;
        } catch (JSONException e) {
            throw new IOException(e);
        }
    }

    private static void icon(Context app, Instance instance) throws IOException {
        try (InputStream in = app.getAssets().open("ender.png")) {
            Bitmap bitmap = BitmapFactory.decodeStream(in);
            if(bitmap != null) instance.encodeNewIcon(bitmap);
        }
    }

    private static Instance find() throws IOException {
        for(Instance instance : Instances.loadAllInstances()) {
            if(NAME.equals(instance.name)) return instance;
        }
        return null;
    }
}
