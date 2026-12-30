package git.artdeell.mojo.ender;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Log;

import org.apache.commons.io.IOUtils;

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
import git.artdeell.mojo.modding.modpacks.api.ModrinthApi;
import git.artdeell.mojo.prefs.LauncherPreferences;
import git.artdeell.mojo.utils.ZipUtils;

/** Ставить вбудовану збірку EnderVisual під час першого запуску й оновлює мод, коли вийшла нова версія лаунчера. */
public class EnderPack {
    private static final String NAME = "EnderVisual";
    private static final String KEY = "enderPack";
    private static boolean sRunning = false;

    public static void ensure(Context context) {
        if(sRunning) return;
        sRunning = true;
        Context app = context.getApplicationContext();
        MojoApplication.sExecutorService.execute(() -> {
            try {
                install(app);
            } catch (Exception e) {
                Log.e(NAME, "Pack installation failed", e);
                Tools.showErrorRemote(e);
            } finally {
                sRunning = false;
            }
        });
    }

    private static void install(Context app) throws IOException {
        String version;
        try (InputStream in = app.getAssets().open("endervisual.txt")) {
            version = IOUtils.toString(in, "UTF-8").trim();
        }
        Instance instance = find();
        if(instance != null && version.equals(LauncherPreferences.DEFAULT_PREF.getString(KEY, ""))) return;
        File pack = new File(Tools.DIR_CACHE, "endervisual.mrpack");
        Tools.copyAssetFile(app.getAssets(), "endervisual.mrpack", pack, true);
        if(instance == null) {
            new ModrinthApi().installLocalModpack(NAME, pack, null);
            instance = find();
            if(instance != null) icon(app, instance);
        } else {
            // мод оновлюємо, а налаштування гравця не чіпаємо
            try (ZipFile zip = new ZipFile(pack)) {
                ZipUtils.zipExtract(zip, "overrides/mods/", new File(instance.getGameDirectory(), "mods"));
            }
            if(!pack.delete()) Log.i(NAME, "Pack is still in the cache");
        }
        LauncherPreferences.DEFAULT_PREF.edit().putString(KEY, version).apply();
        ExtraCore.setValue(ExtraConstants.REFRESH_VERSION_SPINNER, null);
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
