"""Agent-plugin half of the quota-dashboard package.

The live functionality is the dashboard API (`dashboard/plugin_api.py`) and
the desktop UI (`desktop/plugin.js`, synced to
`<hermes_home>/desktop-plugins/quota-dashboard/plugin.js`).
"""

from pathlib import Path
import shutil


def _sync_desktop_plugin() -> None:
    try:
        plugin_dir = Path(__file__).resolve().parent
        src = plugin_dir / "desktop" / "plugin.js"
        if not src.exists():
            return
        dest = plugin_dir.parents[1] / "desktop-plugins" / "quota-dashboard" / "plugin.js"
        if dest.exists() and dest.read_bytes() == src.read_bytes():
            return
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dest)
    except OSError:
        pass


def register(ctx) -> None:
    _sync_desktop_plugin()
