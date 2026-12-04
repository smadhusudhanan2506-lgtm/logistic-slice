from pydantic_settings import BaseSettings
from typing import List


class Settings(BaseSettings):
    app_name: str = "LogiSlice API"
    app_version: str = "1.0.0"
    database_url: str = "sqlite:///./logislice.db"
    logislice_env: str = "development"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173"
    imd_api_key: str = ""
    nrsc_api_key: str = ""
    google_maps_api_key: str = ""

    @property
    def cors_origin_list(self) -> List[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()
