import pytest

from ams_docs_ingest.passages.outline import split_articles
from ams_docs_ingest.passages.translate import translate_passages
from tests.fixtures import ORDINANCE_PAGES


class FakeTranslator:
    model_id = "fake/translator@host"

    def __init__(self) -> None:
        self.calls: list[list[str]] = []

    def translate(self, texts: list[str]) -> list[str]:
        self.calls.append(list(texts))
        return [f"EN: {text}" for text in texts]


def test_each_passage_is_translated_with_the_model_id() -> None:
    translator = FakeTranslator()
    passages = split_articles(["\n".join(page) for page in ORDINANCE_PAGES])
    translated = translate_passages(passages, translator)
    assert [t.text_en for t in translated] == [f"EN: {p.text}" for p in passages]
    assert {t.translation_model for t in translated} == {"fake/translator@host"}
    assert translator.calls == [[p.text for p in passages]]


def test_a_short_translation_is_refused() -> None:
    class ShortTranslator(FakeTranslator):
        def translate(self, texts: list[str]) -> list[str]:
            return []

    passages = split_articles(["\n".join(page) for page in ORDINANCE_PAGES])
    with pytest.raises(ValueError, match="0 translations for 2 passages"):
        translate_passages(passages, ShortTranslator())


def test_openrouter_translator_batches_and_returns_translations() -> None:
    import json

    import httpx

    from ams_docs_ingest.passages.translate import OpenRouterTranslator

    seen: list[httpx.Request] = []

    def handle(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        body = json.loads(request.content)
        texts = json.loads(body["messages"][1]["content"])["texts"]
        payload = {"choices": [{"message": {"content": json.dumps({"translations": [f"EN: {t}" for t in texts]})}}]}
        return httpx.Response(200, json=payload)

    client = httpx.Client(transport=httpx.MockTransport(handle))
    translator = OpenRouterTranslator(client, "https://router.test/api/v1", "test-key", "google/gemini-2.5-flash")
    assert translator.model_id == "google/gemini-2.5-flash"
    assert translator.translate(["a", "b"]) == ["EN: a", "EN: b"]
    assert str(seen[0].url) == "https://router.test/api/v1/chat/completions"
    assert seen[0].headers["authorization"] == "Bearer test-key"
    body = json.loads(seen[0].content)
    assert body["model"] == "google/gemini-2.5-flash"
    assert body["temperature"] == 0


def test_openrouter_translator_retries_a_bad_batch_one_text_at_a_time() -> None:
    import json

    import httpx

    from ams_docs_ingest.passages.translate import OpenRouterTranslator

    def handle(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        texts = json.loads(body["messages"][1]["content"])["texts"]
        translations = ["only one"] if len(texts) > 1 else [f"EN: {texts[0]}"]
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": json.dumps({"translations": translations})}}]},
        )

    client = httpx.Client(transport=httpx.MockTransport(handle))
    translator = OpenRouterTranslator(client, "https://router.test/api/v1", "k", "m")
    assert translator.translate(["a", "b"]) == ["EN: a", "EN: b"]
