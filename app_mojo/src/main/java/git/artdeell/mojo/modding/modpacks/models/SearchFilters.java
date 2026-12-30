package git.artdeell.mojo.modding.modpacks.models;

import org.jetbrains.annotations.Nullable;

/**
 * Search filters, passed to APIs
 */
public class SearchFilters {
    public boolean isModpack;
    public String name;
    /** Modrinth project type: modpack, mod, resourcepack or shader */
    public String projectType = "modpack";
    @Nullable public String mcVersion;

}
