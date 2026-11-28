from pathlib import Path

from policyhuis_ingest.settings import DotenvFirstSettings
from pydantic import SecretStr
from pydantic_settings import SettingsConfigDict

PROJECT_DIR = Path(__file__).resolve().parents[2]
CONFIG_FILE = PROJECT_DIR / "config" / "factors.yaml"


class Settings(DotenvFirstSettings):
    """Settings for loading the energy factors, read from this project's `.env`.

    `cleer_factors_file` is the factor CSV's path, relative to this project or absolute, normally in the gitignored
    `private/` folder; only loading needs it.
    """

    model_config = SettingsConfigDict(env_file=PROJECT_DIR / ".env", extra="ignore")

    def factors_path(self) -> Path | None:
        """The factor CSV's path, resolved against this project when relative."""
        if self.cleer_factors_file is None:
            return None
        return (
            self.cleer_factors_file if self.cleer_factors_file.is_absolute() else PROJECT_DIR / self.cleer_factors_file
        )

    app_database_url: SecretStr
    cleer_factors_file: Path | None = None
