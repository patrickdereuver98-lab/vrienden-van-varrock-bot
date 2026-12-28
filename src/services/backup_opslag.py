"""De bucket (S3) waar de back-ups in staan. Buiten Supabase, zodat ze een storing daar overleven."""

from __future__ import annotations

import asyncio
import os
from dataclasses import dataclass
from typing import Any

import boto3
from botocore.config import Config as BotoConfig


@dataclass(frozen=True)
class BucketConfig:
    endpoint: str
    naam: str
    regio: str
    sleutel: str
    geheim: str


def bucket_uit_omgeving() -> BucketConfig | None:
    """None zolang de bucket niet (helemaal) is ingesteld."""
    waarden = [os.getenv(f"BACKUP_{k}", "").strip() for k in ("ENDPOINT", "BUCKET", "REGION", "KEY_ID", "SECRET")]
    endpoint, naam, regio, sleutel, geheim = waarden
    if not (endpoint and naam and sleutel and geheim):
        return None
    return BucketConfig(endpoint, naam, regio or "auto", sleutel, geheim)


class BackupOpslag:
    """boto3 is synchroon: elke aanroep gaat in een thread, zodat de bot blijft reageren."""

    def __init__(self, config: BucketConfig) -> None:
        self._naam = config.naam
        self._s3: Any = boto3.client(
            "s3", endpoint_url=config.endpoint, region_name=config.regio,
            aws_access_key_id=config.sleutel, aws_secret_access_key=config.geheim,
            config=BotoConfig(connect_timeout=10, read_timeout=60, retries={"max_attempts": 3, "mode": "standard"}))

    async def bewaar(self, naam: str, data: bytes) -> None:
        await asyncio.to_thread(self._s3.put_object, Bucket=self._naam, Key=naam, Body=data,
                                ContentType="application/gzip")

    async def lees(self, naam: str) -> bytes:
        def haal() -> bytes:
            return self._s3.get_object(Bucket=self._naam, Key=naam)["Body"].read()
        return await asyncio.to_thread(haal)

    async def namen(self, voorvoegsel: str) -> list[str]:
        def haal() -> list[str]:
            paginas = self._s3.get_paginator("list_objects_v2").paginate(Bucket=self._naam, Prefix=voorvoegsel)
            return [o["Key"] for p in paginas for o in p.get("Contents", [])]
        return await asyncio.to_thread(haal)

    async def verwijder(self, namen: list[str]) -> None:
        for naam in namen:
            await asyncio.to_thread(self._s3.delete_object, Bucket=self._naam, Key=naam)
