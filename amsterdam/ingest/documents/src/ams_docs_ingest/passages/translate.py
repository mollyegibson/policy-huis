"""Translating Dutch passages to English once, at load time."""

import json
from collections.abc import Sequence
from typing import Protocol

import httpx

from ams_docs_ingest.passages.outline import Passage, TranslatedPassage

BATCH = 8

_SYSTEM = (
    "Translate Dutch legal text to English. Preserve article numbers, section references, names, amounts, dates, "
    "and legal meaning exactly. Return a JSON array of strings in the same order as the input, one translation per "
    "input text. Return only the JSON array."
)


def _parse_json(content: str, model: str) -> dict[str, object]:
    text = content.strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()
    try:
        payload = json.loads(text)
    except json.JSONDecodeError:
        decoder = json.JSONDecoder()
        try:
            payload, _ = decoder.raw_decode(text)
        except json.JSONDecodeError as error:
            raise ValueError(f"{model} returned invalid JSON") from error
    if not isinstance(payload, dict):
        raise ValueError(f"{model} returned translations in an unexpected shape")
    return payload


class Translator(Protocol):
    @property
    def model_id(self) -> str: ...
    def translate(self, texts: Sequence[str]) -> list[str]: ...


class OpenRouterTranslator:
    """Translates text through OpenRouter's OpenAI-compatible chat completions API."""

    def __init__(self, client: httpx.Client, api_url: str, api_key: str, model: str) -> None:
        self._client = client
        self._url = f"{api_url}/chat/completions"
        self._headers = {"Authorization": f"Bearer {api_key}"}
        self._model = model

    @property
    def model_id(self) -> str:
        return self._model

    def translate(self, texts: Sequence[str]) -> list[str]:
        translations: list[str] = []
        for start in range(0, len(texts), BATCH):
            batch = list(texts[start : start + BATCH])
            try:
                translations += self._translate_batch(batch)
            except ValueError:
                for text in batch:
                    translations += self._translate_one(text)
        return translations

    def _translate_one(self, text: str) -> list[str]:
        last_error: ValueError | None = None
        for _ in range(3):
            try:
                return self._translate_batch([text])
            except ValueError as error:
                last_error = error
        try:
            return [self._translate_plain(text)]
        except Exception:
            assert last_error is not None
            raise last_error from None

    def _translate_plain(self, text: str) -> str:
        response = self._client.post(
            self._url,
            headers=self._headers,
            json={
                "model": self._model,
                "temperature": 0,
                "messages": [
                    {
                        "role": "system",
                        "content": (
                            "Translate Dutch legal text to English. Preserve article numbers, section references, "
                            "names, amounts, dates, and legal meaning exactly. Return only the English translation."
                        ),
                    },
                    {"role": "user", "content": text},
                ],
            },
        )
        response.raise_for_status()
        content = response.json()["choices"][0]["message"]["content"]
        if not isinstance(content, str) or not content.strip():
            raise ValueError(f"{self._model} returned an empty translation")
        return content.strip()

    def _translate_batch(self, texts: Sequence[str]) -> list[str]:
        response = self._client.post(
            self._url,
            headers=self._headers,
            json={
                "model": self._model,
                "temperature": 0,
                "response_format": {"type": "json_object"},
                "messages": [
                    {"role": "system", "content": _SYSTEM},
                    {
                        "role": "user",
                        "content": json.dumps(
                            {
                                "texts": list(texts),
                                "format": 'Return {"translations": [string, ...]} with the same length and order.',
                            },
                            ensure_ascii=False,
                        ),
                    },
                ],
            },
        )
        response.raise_for_status()
        content = response.json()["choices"][0]["message"]["content"]
        payload = _parse_json(content, self._model)
        translations = payload.get("translations")
        if not isinstance(translations, list) or not all(isinstance(t, str) for t in translations):
            raise ValueError(f"{self._model} returned translations in an unexpected shape")
        if len(translations) != len(texts):
            raise ValueError(f"{self._model} returned {len(translations)} translations for {len(texts)} texts")
        return translations


def translate_passages(passages: Sequence[Passage], translator: Translator) -> list[TranslatedPassage]:
    """Translate each passage's Dutch text, keeping the original and the model's identifier."""
    translated = translator.translate([passage.text for passage in passages])
    if len(translated) != len(passages):
        raise ValueError(f"{translator.model_id} returned {len(translated)} translations for {len(passages)} passages")
    return [
        TranslatedPassage(passage=passage, text_en=text_en, translation_model=translator.model_id)
        for passage, text_en in zip(passages, translated, strict=True)
    ]
