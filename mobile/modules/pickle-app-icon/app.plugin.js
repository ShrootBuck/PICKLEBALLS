// Registers the alternate Liquid Glass icons in assets/app-icons with Xcode,
// so the app can switch to them with setAlternateIconName. Xcode compiles
// each .icon and writes CFBundleAlternateIcons into Info.plist.
const fs = require("node:fs");
const path = require("node:path");
const {
  IOSConfig,
  withDangerousMod,
  withXcodeProject,
} = require("expo/config-plugins");

const SOURCE = path.join("assets", "app-icons");

function alternateNames(projectRoot) {
  const dir = path.join(projectRoot, SOURCE);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".icon"))
    .map((file) => path.basename(file, ".icon"))
    .sort();
}

function withAlternateAppIcons(config) {
  config = withDangerousMod(config, [
    "ios",
    async (config) => {
      const { projectRoot, platformProjectRoot, projectName } =
        config.modRequest;
      for (const name of alternateNames(projectRoot)) {
        const target = path.join(
          platformProjectRoot,
          projectName,
          `${name}.icon`,
        );
        await fs.promises.rm(target, { recursive: true, force: true });
        await fs.promises.cp(
          path.join(projectRoot, SOURCE, `${name}.icon`),
          target,
          { recursive: true },
        );
      }
      return config;
    },
  ]);
  return withXcodeProject(config, (config) => {
    const project = config.modResults;
    const { projectRoot, projectName } = config.modRequest;
    const names = alternateNames(projectRoot);
    for (const name of names) {
      const filepath = `${projectName}/${name}.icon`;
      if (project.hasFile(filepath)) continue;
      IOSConfig.XcodeUtils.addResourceFileToGroup({
        filepath,
        groupName: projectName,
        project,
        isBuildFile: true,
        verbose: true,
      });
    }
    const [, target] = IOSConfig.Target.findNativeTargetByName(
      project,
      projectName,
    );
    const configurations = IOSConfig.XcodeUtils.getBuildConfigurationsForListId(
      project,
      target.buildConfigurationList,
    );
    for (const [, configuration] of configurations) {
      const settings = configuration.buildSettings;
      if (!settings) continue;
      settings.ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES = `"${names.join(" ")}"`;
      settings.ASSETCATALOG_COMPILER_INCLUDE_ALL_APPICON_ASSETS = "YES";
    }
    return config;
  });
}

module.exports = withAlternateAppIcons;
