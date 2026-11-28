import csv
import hashlib
import io
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from typing import Annotated

import psycopg
import yaml
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

HEADER = [
    "release",
    "cleer_model",
    "input_wh_per_token",
    "input_sd_wh_per_token",
    "output_wh_per_token",
    "output_sd_wh_per_token",
]

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class FactorRow(BaseModel):
    """One CLEER model's per-token accelerator energy, in watt-hours, with its deviation where SAIG gave one."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    release: Name
    cleer_model: Name
    input_wh_per_token: Annotated[Decimal, Field(gt=0)]
    input_sd_wh_per_token: Annotated[Decimal, Field(ge=0)] | None
    output_wh_per_token: Annotated[Decimal, Field(gt=0)]
    output_sd_wh_per_token: Annotated[Decimal, Field(ge=0)] | None

    @field_validator("input_sd_wh_per_token", "output_sd_wh_per_token", mode="before")
    @classmethod
    def _blank_is_none(cls, value: object) -> object:
        return None if isinstance(value, str) and value.strip() == "" else value


class FactorFile(BaseModel):
    """`config/factors.yaml`: how the factor file was received."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    received: Name


def read_config(path: Path) -> FactorFile:
    return FactorFile.model_validate(yaml.safe_load(path.read_text()))


def read_factors(data: bytes) -> list[FactorRow]:
    """The rows of a factor CSV, which must have exactly `HEADER` and at most one row per release and model."""
    reader = csv.DictReader(io.StringIO(data.decode("utf-8")))
    if reader.fieldnames != HEADER:
        raise ValueError(f"the factor file's header is {reader.fieldnames}, expected {HEADER}")
    rows = [FactorRow.model_validate(row) for row in reader]
    if not rows:
        raise ValueError("the factor file holds no rows")
    keys = [(row.release, row.cleer_model) for row in rows]
    repeated = sorted({key for key in keys if keys.count(key) > 1})
    if repeated:
        raise ValueError(f"the factor file repeats {repeated}")
    return rows


@dataclass(frozen=True)
class LoadResult:
    releases: list[str]
    row_count: int
    skipped: bool


def load_factors(conn: psycopg.Connection, data: bytes, received: str, loader_version: str) -> LoadResult:
    """Replace the rows of every release in the file with the file's rows, in one transaction, recording the file's
    SHA-256, how it was received and the loader's version. A file already loaded, by its hash, is skipped."""
    rows = read_factors(data)
    digest = hashlib.sha256(data).hexdigest()
    releases = sorted({row.release for row in rows})
    loaded = conn.execute(
        "SELECT count(*) FROM energy.cleer_factors WHERE release = ANY(%s) AND source_sha256 = %s", (releases, digest)
    ).fetchone()
    if loaded is not None and loaded[0] == len(rows):
        return LoadResult(releases=releases, row_count=0, skipped=True)
    with conn.transaction():
        conn.execute("DELETE FROM energy.cleer_factors WHERE release = ANY(%s)", (releases,))
        with conn.cursor() as cur:
            cur.executemany(
                "INSERT INTO energy.cleer_factors (release, cleer_model, input_wh_per_token, input_sd_wh_per_token, "
                "output_wh_per_token, output_sd_wh_per_token, source_sha256, received, loader_version) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)",
                [
                    (
                        row.release,
                        row.cleer_model,
                        row.input_wh_per_token,
                        row.input_sd_wh_per_token,
                        row.output_wh_per_token,
                        row.output_sd_wh_per_token,
                        digest,
                        received,
                        loader_version,
                    )
                    for row in rows
                ],
            )
    return LoadResult(releases=releases, row_count=len(rows), skipped=False)
