"""The Basiswetten Bestand: each state of a Dutch national regulation as XML.

The repository serves every regulation's manifest, which lists each state the regulation has ever had with that
state's SHA-512, and then each state's own XML. A state is immutable once published, so its content hash identifies
the version that was loaded, and the hash the publisher gives is verified before the state is accepted.

The Bestand holds national law only: a city's own ordinances are not in it, because the repository's collection is
national. A corpus therefore names regulations individually, rather than selecting them by legal area.
"""

import hashlib
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, StringConstraints

SERVICE = "https://repository.officiele-overheidspublicaties.nl"
"""Where the repository serves the Bestand; every URL here is built from it."""

LICENSE = "CC-0"
"""The licence the publisher states for the Bestand, on data.overheid.nl."""

LATEST = "latest"

_END_OF_TIME = date.max
"""`einddatum` of the state that is in force now, as the manifest writes it (9999-12-31)."""


class BwbSource(BaseModel):
    """One state of one regulation in the Basiswetten Bestand, as the repository publishes it.

    `bwb_id` is the regulation's identifier (`BWBR` for a law or order in council, `BWBV` for a treaty). `expression`
    names the state to load: `latest` for the one in force now, or the state's own label, which is its date of entry
    into force with an index when that date carries more than one state, such as `2024-07-01_0`.

    Title and publisher are declared, as they are for a PDF: the state's XML carries the regulation's full intitule,
    while the short title it is cited by and the department answer it sit in the regulation's separate metadata
    record, which is not downloaded. The catalogue's title and authority are the declaration, on data.overheid.nl.

    `raw_table` names the raw table its articles load into when several regulations share one.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    kind: Literal["bwb"]
    bwb_id: Annotated[str, StringConstraints(pattern=r"^BWB[RVBW][0-9]+$")]
    expression: Annotated[str, StringConstraints(pattern=r"^(latest|[0-9]{4}-[0-9]{2}-[0-9]{2}(_[0-9]+)?)$")] = LATEST
    title: str
    publisher: str
    raw_table: str | None = None
    format: Literal["xml"]


@dataclass(frozen=True)
class State:
    """One state of a regulation, as the regulation's manifest lists it."""

    label: str
    in_force_from: date
    in_force_to: date
    sha512: str
    size: int | None
    file_name: str


@dataclass(frozen=True)
class Lid:
    """One numbered subdivision of an article."""

    number: str
    text: str


@dataclass(frozen=True)
class Division:
    """One named division above an article, such as a chapter, a title or a book."""

    label: str
    number: str
    title: str


@dataclass(frozen=True)
class Article:
    """One article of a state: its label and number, the divisions it sits in, and its text."""

    label: str
    number: str
    path: str | None
    heading: str
    in_force: date | None
    ancestors: list[Division]
    lids: list[Lid]
    text: str


@dataclass(frozen=True)
class StateDocument:
    """A state's own XML: which regulation and version it is, and its articles in document order."""

    bwb_id: str
    in_force_from: date
    intitule: str
    articles: list[Article]


def work_url(bwb_id: str) -> str:
    """Where the regulation's versions are described for a reader."""
    return f"{SERVICE}/bwb/{bwb_id}"


def manifest_url(bwb_id: str) -> str:
    return f"{work_url(bwb_id)}/manifest.xml"


def state_url(bwb_id: str, state: State) -> str:
    """Where one state's XML is served: its label names the directory, its file name the file."""
    return f"{work_url(bwb_id)}/{state.label}/xml/{state.file_name}"


def _date(metadata: ET.Element, tag: str) -> date:
    value = metadata.findtext(tag)
    if value is None:
        raise ValueError(f"a state's metadata has no {tag}")
    return date.fromisoformat(value.strip())


def parse_manifest(data: bytes) -> tuple[str, list[State]]:
    """The latest state's label and every state a regulation's manifest lists, in the manifest's order.

    A manifest is regenerated whenever the regulation changes, and each generation is dated, so it is read but its
    bytes are not what the load is identified by.
    """
    root = ET.fromstring(data)
    if root.tag != "work":
        raise ValueError(f"expected a regulation's manifest, found <{root.tag}>")
    latest = (root.get("_latestItem") or "").split("/", 1)[0]
    states: list[State] = []
    for expression in root.findall("expression"):
        label = expression.get("label")
        metadata = expression.find("metadata")
        if label is None or metadata is None:
            raise ValueError("the manifest holds an expression without a label or metadata")
        xml = next((m for m in expression.findall("manifestation") if m.get("label") == "xml"), None)
        hashcode = xml.findtext("metadata/hashcode") if xml is not None else None
        size = xml.findtext("metadata/size") if xml is not None else None
        item = xml.find("item") if xml is not None else None
        if hashcode is None or item is None or item.get("label") is None:
            raise ValueError(f"the manifest's expression {label} holds no XML manifestation")
        states.append(
            State(
                label=label,
                in_force_from=_date(metadata, "datum_inwerkingtreding"),
                in_force_to=_date(metadata, "einddatum"),
                sha512=hashcode.strip(),
                size=int(size) if size is not None and size.strip() else None,
                file_name=str(item.get("label")),
            )
        )
    if not states:
        raise ValueError("the manifest lists no states")
    return latest, states


def select_state(states: list[State], latest: str, wanted: str) -> State:
    """The state `wanted` names: `latest` for the one in force now, else a label, or a date when it carries one state.

    Fails naming the states the regulation does have, so a corpus that names a state that does not exist is a loud
    failure rather than a silent fallback to another version.
    """
    labels = [state.label for state in states]
    if wanted == LATEST:
        chosen = next((state for state in states if state.label == latest), None)
        if chosen is not None:
            return chosen
        current = [state for state in states if state.in_force_to == _END_OF_TIME]
        if len(current) == 1:
            return current[0]
        raise ValueError(f"the manifest marks no latest state; it holds {', '.join(labels)}")
    exact = [state for state in states if state.label == wanted]
    if len(exact) == 1:
        return exact[0]
    on_date = [state for state in states if state.label.split("_", 1)[0] == wanted]
    if len(on_date) == 1:
        return on_date[0]
    raise ValueError(f"the regulation has no state {wanted}; it holds {', '.join(labels)}")


def verify_state(state: State, data: bytes) -> None:
    """Refuse a state whose bytes do not match the size and SHA-512 its manifest published.

    The size is checked first because a stale manifest usually disagrees on both, and naming the byte counts says
    more about which side is wrong than the two hashes do.
    """
    if state.size is not None and len(data) != state.size:
        raise ValueError(
            f"{state.label}: the downloaded state is {len(data)} bytes, not the manifest's {state.size}; "
            "the manifest and the file the repository serves disagree"
        )
    digest = hashlib.sha512(data).hexdigest()
    if digest != state.sha512:
        raise ValueError(f"{state.label}: the downloaded state hashes to {digest}, not the manifest's {state.sha512}")


def _blocks(element: ET.Element) -> list[str]:
    """An element's paragraphs and list items as text, skipping its heading and the publisher's metadata."""
    parts: list[str] = []
    for child in element:
        if child.tag in {"kop", "meta-data"}:
            continue
        if child.tag == "al":
            text = " ".join("".join(child.itertext()).split())
            if text:
                parts.append(text)
        elif child.tag == "lijst":
            for item in child.findall("li"):
                text = " ".join("".join(item.itertext()).split())
                if text:
                    parts.append(text)
        elif child.tag in {"lid", "artikel"}:
            parts.extend(_blocks(child))
    return parts


def _article(element: ET.Element, ancestors: list[Division]) -> Article:
    label = element.get("label") or ""
    number = element.findtext("kop/nr") or label.removeprefix("Artikel ").strip()
    if element.tag == "enig-artikel":
        # A one-article regulation has no <kop>; it is cited as article 1.
        number = number or "1"
        label = label or f"Artikel {number}"
    heading = " ".join(part for part in (label.strip(), (element.findtext("kop/titel") or "").strip()) if part)
    in_force = element.get("inwerking")
    lids = [
        Lid(number=(lid.findtext("lidnr") or "").strip(), text="\n".join(_blocks(lid)))
        for lid in element.findall("lid")
    ]
    return Article(
        label=label.strip(),
        number=number.strip(),
        path=element.get("bwb-ng-variabel-deel"),
        heading=heading or f"Artikel {number.strip()}",
        in_force=date.fromisoformat(in_force) if in_force else None,
        ancestors=ancestors,
        lids=lids,
        text="\n".join(_blocks(element)),
    )


_DIVISIONS = frozenset({"boek", "deel", "titeldeel", "titel", "afdeling", "hoofdstuk", "paragraaf"})


def _ancestors(element: ET.Element, parents: dict[ET.Element, ET.Element]) -> list[Division]:
    """The named divisions an article sits in, outermost first.

    Each division's name is its heading's label, number and title; a division without a heading is not named, so an
    article's context never holds an empty step.
    """
    found: list[Division] = []
    node = element
    while node in parents:
        parent = parents[node]
        if parent.tag in _DIVISIONS:
            kop = parent.find("kop")
            if kop is not None:
                found.append(
                    Division(
                        label=(kop.findtext("label") or "").strip(),
                        number=(kop.findtext("nr") or "").strip(),
                        title=" ".join((kop.findtext("titel") or "").split()),
                    )
                )
        node = parent
    return list(reversed(found))


def parse_state(data: bytes) -> StateDocument:
    """A state's XML as its regulation, its date of entry into force and its articles in document order.

    The articles are those of the state's own text, under `<wetgeving>`; the amendment history the file also carries
    under `<bwb-wijzigingen>` repeats older article texts and is not part of the state. A regulation that holds a
    single article carries it as `<enig-artikel>` rather than `<artikel>`, and is read as article 1.
    """
    root = ET.fromstring(data)
    bwb_id = root.get("bwb-id")
    in_force = root.get("inwerkingtreding")
    if root.tag != "toestand" or bwb_id is None or in_force is None:
        raise ValueError("expected a state's <toestand> XML with its bwb-id and date of entry into force")
    legislation = root.find("wetgeving")
    if legislation is None:
        raise ValueError(f"{bwb_id} {in_force}: the state holds no <wetgeving>")
    parents = {child: parent for parent in legislation.iter() for child in parent}
    articles = [
        _article(element, _ancestors(element, parents))
        for element in legislation.iter()
        if element.tag in {"artikel", "enig-artikel"} and element.get("status") != "vervallen"
    ]
    if not articles:
        raise ValueError(f"{bwb_id} {in_force}: the state holds no articles")
    return StateDocument(
        bwb_id=bwb_id,
        in_force_from=date.fromisoformat(in_force),
        intitule=" ".join((legislation.findtext("intitule") or "").split()),
        articles=articles,
    )
