"""Bridge attaching optional sandboxed modules (`modules/*`) to Kaelox Python runtime."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

_REPO_ROOT = Path(__file__).resolve().parents[2]
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from modules.api_registry.worker import ApiRegistryWorker  # noqa: E402
from modules.genui.worker import GenUiWorker  # noqa: E402
from modules.gods_eye.feeds import GodsEyeWorker  # noqa: E402
from modules.horizon_radar.worker import HorizonRadarWorker  # noqa: E402
from modules.live_cam.worker import LiveCamWorker  # noqa: E402
from modules.openultron_pilot.worker import OpenUltronPilotWorker  # noqa: E402
from modules.redteam_lab.worker import RedTeamLabWorker  # noqa: E402
from modules.trading_agents.worker import TradingAgentsWorker  # noqa: E402


class ModulesManager:
    def __init__(
        self,
        config_path: Optional[Path] = None,
        workspace_root: Optional[Path] = None,
        data_dir: Optional[Path] = None,
    ) -> None:
        self.config_path = config_path or (_REPO_ROOT / "config" / "modules.json")
        self.live_cam = LiveCamWorker(config_path=self.config_path)
        self.gods_eye = GodsEyeWorker(config_path=self.config_path)
        self.horizon_radar = HorizonRadarWorker(config_path=self.config_path)
        self.api_registry = ApiRegistryWorker(config_path=self.config_path)
        self.redteam_lab = RedTeamLabWorker(config_path=self.config_path, workspace_root=workspace_root)
        self.genui = GenUiWorker(config_path=self.config_path)
        self.openultron_pilot = OpenUltronPilotWorker(
            config_path=self.config_path,
            db_path=(data_dir / "openultron_macros.sqlite") if data_dir else None,
        )
        self.trading_agents = TradingAgentsWorker(
            config_path=self.config_path,
            backup_dir=(data_dir / "backups") if data_dir else None,
        )

    def statuses(self) -> List[Dict[str, Any]]:
        return [
            self.live_cam.status(),
            self.gods_eye.status(),
            self.horizon_radar.status(),
            self.api_registry.status(),
            self.redteam_lab.status(),
            self.genui.status(),
            self.openultron_pilot.status(),
            self.trading_agents.status(),
        ]

    def summary(self) -> Dict[str, Any]:
        return {
            "modules": self.statuses(),
            "local_only_default": True,
        }
