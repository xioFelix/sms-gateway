# Sourced by Magisk. Never stop the running version during a staged install.
[ "$BOOTMODE" = true ] || abort "! 仅支持在已启动的 Android 系统中用 Magisk 安装"
[ "$(getprop ro.product.model)" = PLZ110 ] || abort "! 本包适配一加 15T (PLZ110)"
[ "$MAGISK_VER_CODE" -ge 28000 ] || abort "! 需要 Magisk 28 或更新版本"
(cd "$MODPATH" && sha256sum -c files.sha256 >/dev/null) || abort "! 安装文件校验失败"
set_perm_recursive "$MODPATH/scripts" 0 0 0755 0755
set_perm "$MODPATH/scripts/repair.dex" 0 0 0400
for f in service.sh action.sh uninstall.sh; do set_perm "$MODPATH/$f" 0 0 0755; done
/system/bin/sh "$MODPATH/scripts/ctl" prepare || abort "! 未识别到受支持的旧版或现有配置。旧入口保持原样"
ui_print "- 配置和回退文件已就绪。重启后由模块接管。"
ui_print "- 后续使用同 ID ZIP 覆盖更新。请勿同时部署旧脚本。"
