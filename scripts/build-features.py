"""Build the extra study decks from Natural Earth GeoJSON (v5.1.2)."""

import argparse
import json
from math import fsum
from pathlib import Path
import re
import runpy

ROOT = Path(__file__).resolve().parents[1]
map_tools = runpy.run_path(str(ROOT / "scripts/build-maps.py"))
simplify_ring = map_tools["simplify_ring"]
label_coordinates = map_tools["label_coordinates"]

OCEANS = {
    "Pacific Ocean": (-149, 8),
    "Atlantic Ocean": (-40, 12),
    "Indian Ocean": (78, -18),
    "Arctic Ocean": (30, 79),
    "Southern Ocean": (5, -62),
}
SEAS = [
    "Mediterranean Sea", "Caribbean Sea", "Red Sea", "Black Sea", "Baltic Sea",
    "North Sea", "South China Sea", "Bering Sea", "Arabian Sea", "Sea of Japan",
    "Coral Sea", "Tasman Sea", "Philippine Sea", "Norwegian Sea", "Labrador Sea",
    "Sea of Okhotsk", "Yellow Sea", "East China Sea", "Java Sea", "Aegean Sea",
    "Adriatic Sea", "Barents Sea", "Beaufort Sea", "Weddell Sea", "Ross Sea",
    "Gulf of Mexico", "Persian Gulf", "Bay of Bengal", "Hudson Bay", "Gulf of Alaska",
    "English Channel", "Strait of Gibraltar", "Strait of Malacca",
]
# Natural Earth only supplies coastal fragments for this strait. Use the IHO entrance limits
# catalogued at https://www.ncei.noaa.gov/archive/archive-management-system/OAS/bin/prd/jquery/seaname/details/4.
GIBRALTAR_EXTENT = [[[
    (-6.0333, 36.1833), (-5.3444, 36.1106), (-5.2833, 35.9), (-5.9233, 35.7933),
]]]
LAKES = {
    "Lake Superior": ("Lake Superior",),
    "Lake Michigan": ("Lake Michigan",),
    "Lake Huron": ("Lake Huron",),
    "Lake Erie": ("Lake Erie",),
    "Lake Ontario": ("Lake Ontario",),
    "Lake Victoria": ("Lake Victoria",),
    "Lake Baikal": ("Lake Baikal",),
    "Lake Tanganyika": ("Lake Tanganyika",),
    "Lake Malawi": ("Lake Malawi", "Lake Nyasa", "Lago Niassa"),
    "Lago Titicaca": ("Lake Titicaca",),
    "Lake Winnipeg": ("Lake Winnipeg",),
    "Great Bear Lake": ("Great Bear Lake",),
    "Great Slave Lake": ("Great Slave Lake",),
    "Lake Ladoga": ("Lake Ladoga",),
    "Lake Onega": ("Lake Onega",),
    "Lago de Nicaragua": ("Lake Nicaragua", "Lago de Nicaragua", "Cocibolca"),
    "Lake Chad": ("Lake Chad",),
    "Lake Turkana": ("Lake Turkana",),
    "Lake Geneva": ("Lake Geneva", "Lac Léman", "Lake Léman"),
    "Dead Sea": ("Dead Sea", "Salt Sea"),
    "Great Salt Lake": ("Great Salt Lake",),
    "Lake Tahoe": ("Lake Tahoe",),
    "Lake Balkhash": ("Lake Balkhash",),
}

def load(path):
    return json.loads(Path(path).read_text())["features"]


def polygon_data(feature):
    geometry = feature["geometry"]
    polygons = geometry["coordinates"]
    if geometry["type"] == "Polygon":
        polygons = [polygons]
    simplified = []
    for polygon in polygons:
        rings = [simplify_ring(ring, 0.047) for ring in polygon]
        if rings[0]:
            simplified.append([ring for ring in rings if ring])
    return simplified


def anchor(polygons):
    def area(ring):
        return abs(sum(x * b - a * y for (x, y), (a, b) in zip(ring, ring[1:] + ring[:1])))
    ring = max((polygon[0] for polygon in polygons), key=area)
    lon, lat = zip(*ring)
    return (round(fsum(lon) / len(lon), 4), round(fsum(lat) / len(lat), 4))


def generate(states_path, marine_path, lakes_path):
    catalog = []
    geography = []

    def add(category, name, aliases, polygons, coordinates=None, code=None):
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
        place_id = code or f"{category}-{slug}"
        assert polygons, name
        geography.append([place_id, label_coordinates(coordinates or anchor(polygons), polygons), polygons])
        catalog.append({"id": place_id, "name": name, "category": category, "aliases": list(dict.fromkeys(aliases))})

    states = [item for item in load(states_path)
              if item["properties"]["adm0_a3"] == "USA" and item["properties"]["type_en"] == "State"]
    assert len(states) == 50
    important_states = ["California", "Texas", "New York", "Florida", "Alaska", "Hawaii", "Washington", "Illinois"]
    states.sort(key=lambda item: (item["properties"]["name"] not in important_states, item["properties"]["name"]))
    for item in states:
        props = item["properties"]
        add("states", props["name"], [props["postal"]],
            polygon_data(item), (props["longitude"], props["latitude"]), props["iso_3166_2"])

    marine = load(marine_path)
    marine_by_name = {item["properties"]["name"]: item for item in marine}
    for name, coordinates in OCEANS.items():
        parts = [item for item in marine if item["properties"]["featurecla"] == "ocean"
                 and item["properties"]["name_en"] == name]
        aliases = [name.removesuffix(" Ocean")]
        if len(parts) > 1:
            base = name.removesuffix(" Ocean")
            aliases.extend([f"North {base}", f"South {base}", *[item["properties"]["name"] for item in parts]])
        add("oceans", name, aliases, [polygon[:1] for item in parts for polygon in polygon_data(item)], coordinates)

    for name in SEAS:
        item = marine_by_name[name]
        aliases = [item["properties"]["namealt"]] if item["properties"]["namealt"] else []
        if name in ("Mediterranean Sea", "Caribbean Sea"):
            aliases.append(name.removesuffix(" Sea"))
        if name == "Gulf of Mexico":
            aliases.append("Gulf of America")
        if name == "Strait of Gibraltar":
            add("seas", name, aliases, GIBRALTAR_EXTENT, (-5.63, 35.99))
        else:
            add("seas", name, aliases, polygon_data(item))

    lakes = {item["properties"]["name"]: item for item in load(lakes_path)}
    for source, (name, *aliases) in LAKES.items():
        add("lakes", name, [name.removeprefix("Lake "), *aliases] if name.startswith("Lake ") else aliases,
            polygon_data(lakes[source]))
    add("lakes", "Caspian Sea", ["Caspian"], polygon_data(marine_by_name["Caspian Sea"]))
    assert len({row["id"] for row in catalog}) == len(catalog)

    deck = ",\n".join("  " + json.dumps(row, ensure_ascii=False) for row in catalog)
    (ROOT / "feature-catalog.js").write_text(f"export const features = [\n{deck}\n]\n")
    (ROOT / "assets/physical-geography.json").write_text(json.dumps(geography, separators=(",", ":")))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("states")
    parser.add_argument("marine")
    parser.add_argument("lakes")
    args = parser.parse_args()
    generate(args.states, args.marine, args.lakes)
