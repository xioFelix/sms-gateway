#!/system/bin/sh
# Keep existing protection when removing the unified module.
/system/bin/sh "${0%/*}/scripts/ctl" revert
