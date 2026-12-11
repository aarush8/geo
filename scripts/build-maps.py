from collections import defaultdict
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTINENTS = {
    "africa": ("Africa", "DZA AGO BEN BWA BFA BDI CPV CMR CAF TCD COM COG COD DJI EGY GNQ ERI SWZ ETH GAB GMB GHA GIN GNB CIV KEN LSO LBR LBY MDG MWI MLI MRT MUS MAR MOZ NAM NER NGA RWA STP SEN SYC SLE SOM ZAF SSD SDN TZA TGO TUN UGA ZMB ZWE"),
    "asia": ("Asia", "AFG ARM AZE BHR BGD BTN BRN KHM CHN CYP GEO IND IDN IRN IRQ ISR JPN JOR KAZ KWT KGZ LAO LBN MYS MDV MNG MMR NPL PRK OMN PAK PSE PHL QAT SAU SGP KOR LKA SYR TJK THA TLS TUR TKM ARE UZB VNM YEM"),
    "europe": ("Europe", "ALB AND AUT BLR BEL BIH BGR HRV CZE DNK EST FIN FRA DEU GRC VAT HUN ISL IRL ITA LVA LIE LTU LUX MLT MDA MCO MNE NLD MKD NOR POL PRT ROU RUS SMR SRB SVK SVN ESP SWE CHE UKR GBR"),
    "north-america": ("North America", "ATG BHS BRB BLZ CAN CRI CUB DMA DOM SLV GRD GTM HTI HND JAM MEX NIC PAN KNA LCA VCT TTO USA"),
    "south-america": ("South America", "ARG BOL BRA CHL COL ECU GUY PRY PER SUR URY VEN"),
    "oceania": ("Oceania", "AUS FJI KIR MHL FSM NRU NZL PLW PNG WSM SLB TON TUV VUT"),
}
INTRO_ORDER = {
    "africa": "EGY ZAF KEN NGA MAR MDG ETH GHA",
    "asia": "IND JPN CHN KOR VNM THA IDN SAU",
    "europe": "FRA ITA ESP GBR DEU GRC NOR SWE",
    "north-america": "CAN MEX USA CUB JAM GTM PAN CRI",
    "south-america": "BRA ARG CHL PER COL ECU URY BOL",
    "oceania": "AUS NZL PNG FJI SLB WSM VUT TON",
}
NAMES = {
    "CHN": ("China", "People's Republic of China", "PRC"),
    "COG": ("Republic of the Congo", "Republic of Congo", "Congo Brazzaville", "Congo Republic"),
    "COD": ("Democratic Republic of the Congo", "Democratic Republic of Congo", "DR Congo", "DRC", "Congo Kinshasa"),
    "CPV": ("Cabo Verde", "Cape Verde"),
    "CIV": ("Côte d’Ivoire", "Ivory Coast"),
    "CZE": ("Czechia", "Czech Republic"),
    "FSM": ("Micronesia", "Federated States of Micronesia", "FSM"),
    "BHS": ("Bahamas", "The Bahamas"),
    "GMB": ("Gambia", "The Gambia"),
    "MMR": ("Myanmar", "Burma"),
    "PSE": ("Palestine", "State of Palestine"),
    "SWZ": ("Eswatini", "Swaziland"),
    "TLS": ("Timor-Leste", "East Timor"),
    "TUR": ("Türkiye", "Turkey"),
    "VAT": ("Vatican City", "Vatican", "Holy See"),
    "KOR": ("South Korea", "Republic of Korea", "ROK"),
    "PRK": ("North Korea", "Democratic People's Republic of Korea", "DPRK"),
    "ARE": ("United Arab Emirates", "UAE", "U.A.E."),
    "GBR": ("United Kingdom", "UK", "U.K.", "United Kingdom of Great Britain and Northern Ireland"),
    "USA": ("United States", "United States of America", "USA", "US", "U.S.", "U.S.A."),
    "RUS": ("Russia", "Russian Federation"),
    "LAO": ("Laos", "Lao People's Democratic Republic", "Lao PDR"),
    "MDA": ("Moldova", "Republic of Moldova"),
    "TZA": ("Tanzania", "United Republic of Tanzania"),
    "IRN": ("Iran", "Islamic Republic of Iran"),
    "SYR": ("Syria", "Syrian Arab Republic"),
    "BRN": ("Brunei", "Brunei Darussalam"),
    "BOL": ("Bolivia", "Plurinational State of Bolivia"),
    "VEN": ("Venezuela", "Bolivarian Republic of Venezuela"),
    "KNA": ("Saint Kitts and Nevis", "St Kitts and Nevis"),
    "LCA": ("Saint Lucia", "St Lucia"),
    "VCT": ("Saint Vincent and the Grenadines", "St Vincent and the Grenadines", "Saint Vincent and Grenadines"),
    "STP": ("São Tomé and Príncipe", "Sao Tome & Principe"),
    "BIH": ("Bosnia and Herzegovina", "Bosnia & Herzegovina"),
    "TTO": ("Trinidad and Tobago", "Trinidad & Tobago"),
    "ATG": ("Antigua and Barbuda", "Antigua & Barbuda"),
}
PALETTE = {
    "africa": "#8eae97", "asia": "#a0bba6", "europe": "#9eb8a3",
    "north-america": "#a3bea9", "south-america": "#8fae97", "oceania": "#9ab59f",
}


def simplify_line(points, tolerance):
    if len(points) <= 2:
        return points
    first, last = points[0], points[-1]
    dx, dy = last[0] - first[0], last[1] - first[1]
    length = dx * dx + dy * dy
    peak = tolerance * tolerance
    split = 0
    for index in range(1, len(points) - 1):
        x, y = points[index][0] - first[0], points[index][1] - first[1]
        fraction = max(0, min(1, (x * dx + y * dy) / length)) if length else 0
        distance = (x - fraction * dx) ** 2 + (y - fraction * dy) ** 2
        if distance > peak:
            peak, split = distance, index
    if not split:
        return [first, last]
    return simplify_line(points[: split + 1], tolerance)[:-1] + simplify_line(points[split:], tolerance)


def simplify_ring(ring, scale):
    width = max(p[0] for p in ring) - min(p[0] for p in ring)
    height = max(p[1] for p in ring) - min(p[1] for p in ring)
    span = max(width, height)
    tolerance = max(0.0001, min(scale, span / 140))
    points = simplify_line(ring, tolerance)[:-1]
    rounded = list(dict.fromkeys((round(x, 4), round(y, 4)) for x, y in points))
    return rounded if len(rounded) >= 3 else []


def world_project(lon, lat):
    phi = math.radians(lat)
    square = phi * phi
    x = lon * (0.8707 + square * (-0.131979 + square * (-0.013791 + square ** 2 * (0.003971 - 0.001529 * square))))
    y = -lat * (1.007226 + square * (0.015085 + square ** 2 * (-0.044475 + square * (0.028874 - 0.005916 * square))))
    return 430 + x * 2.58, 236 + y * 2.58


def svg_path(polygons, project):
    paths = []
    for polygon in polygons:
        for ring in polygon:
            coordinates = " ".join(f"{x:.1f},{y:.1f}" for x, y in (project(*point) for point in ring))
            paths.append(f"M{coordinates}Z")
    return "".join(paths)


def write_visuals(features):
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 860 410">']
    for code, shape, region in features:
        if code == "ATA":
            continue
        reduced = []
        for polygon in shape:
            ring = polygon[0]
            if max(max(p[axis] for p in ring) - min(p[axis] for p in ring) for axis in (0, 1)) < 0.36:
                continue
            outer = simplify_ring(ring + ring[:1], 0.24)
            if outer:
                reduced.append([outer])
        if reduced:
            color = PALETTE.get(region, "#bacabd")
            svg.append(f'<path d="{svg_path(reduced, world_project)}" fill="{color}" stroke="#edf3eb" stroke-width=".85" stroke-linejoin="round"/>')
    svg.append("</svg>")
    (ROOT / "assets/world.svg").write_text("\n".join(svg) + "\n")

    windows = {
        "africa": (-26, -38, 58, 38),
        "asia": (24, -12, 180, 80),
        "europe": (-25, 33, 52, 72),
        "north-america": (-173, 6, -13, 84),
        "south-america": (-90, -57, -32, 14),
        "oceania": (108, -50, 191, 8),
    }
    sheet = ['<svg xmlns="http://www.w3.org/2000/svg">']
    for region, (west, south, east, north) in windows.items():
        ratio = min(46 / (east - west), 34 / (north - south))
        center_x, center_y = (west + east) / 2, (south + north) / 2

        def project(x, y):
            if region == "oceania" and x < 0:
                x += 360
            return 26 + (x - center_x) * ratio, 19 - (y - center_y) * ratio

        sheet.append(f'<symbol id="{region}" viewBox="0 0 52 38">')
        for code, shape, feature_region in features:
            if feature_region != region or (region == "europe" and code == "RUS"):
                continue
            if region == "asia" and code == "CYP":
                continue
            reduced = []
            for polygon in shape:
                ring = polygon[0]
                xs = [x + 360 if region == "oceania" and x < 0 else x for x, y in ring]
                ys = [p[1] for p in ring]
                if min(xs) < west or max(xs) > east or min(ys) < south or max(ys) > north:
                    continue
                if max(max(xs) - min(xs), max(ys) - min(ys)) < 1.3:
                    continue
                outer = simplify_ring(ring + ring[:1], 0.32)
                if outer:
                    reduced.append([outer])
            if reduced:
                sheet.append(f'<path d="{svg_path(reduced, project)}"/>')
        sheet.append("</symbol>")
    sheet.append("</svg>")
    (ROOT / "assets/continents.svg").write_text("\n".join(sheet) + "\n")


def simplify_geometry(geometry):
    polygons = geometry["coordinates"]
    if geometry["type"] == "Polygon":
        polygons = [polygons]
    simplified = []
    for polygon in polygons:
        rings = [simplify_ring(ring, 0.065) for ring in polygon]
        if rings[0]:
            simplified.append([ring for ring in rings if ring])
    return simplified


def horizontal_spans(polygon, latitude):
    crossings = []
    for ring in polygon:
        for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
            if (y1 > latitude) != (y2 > latitude):
                crossings.append(x1 + (x2 - x1) * (latitude - y1) / (y2 - y1))
    crossings.sort()
    return zip(crossings[::2], crossings[1::2])


def label_coordinates(coordinates, polygons):
    longitude, latitude = coordinates
    if any(west < longitude < east for polygon in polygons for west, east in horizontal_spans(polygon, latitude)):
        return coordinates

    candidates = []
    for polygon in polygons:
        south = min(point[1] for point in polygon[0])
        north = max(point[1] for point in polygon[0])
        for fraction in (0.5, 0.25, 0.75, 0.12, 0.88, 0.03, 0.97):
            y = south + fraction * (north - south)
            for west, east in horizontal_spans(polygon, y):
                if west < east:
                    x = (west + east) / 2
                    distance = math.hypot((x - longitude + 180) % 360 - 180, y - latitude)
                    candidates.append((distance, x, y))
    if candidates:
        _, x, y = min(candidates)
        return [x, y]
    return coordinates


ADMIN_CODES = {"PSX": "PSE", "SDS": "SSD"}
UNIT_NAMES = {
    "BFR": "Flanders", "BWR": "Wallonia", "BCR": "Brussels-Capital Region",
    "CCK": "Cocos (Keeling) Islands", "ECG": "Galápagos Islands", "JPK": "Hokkaido",
    "KNX": "Korean Demilitarized Zone (south)", "KNZ": "Korean Demilitarized Zone (north)",
    "FSA": "French Southern and Antarctic Lands", "IOD": "Diego Garcia", "RUC": "Crimea",
    "KOJ": "Jeju Island", "TLP": "Oecusse", "GNA": "Annobón", "PGA": "Spratly Islands",
}
DISPLAY_PARENT = {
    "ATG", "AUS", "BEL", "BIH", "CHL", "DNK", "ECU", "ESP", "FRA", "GBR", "GEO", "GNQ",
    "IND", "IOA", "IRQ", "ITA", "JPN", "NLD", "NOR", "NZL", "PNG", "PRT", "SRB",
    "STP", "TLS", "TTO", "TZA", "USA", "YEM", "ZAF",
}


def write_map_units(source, countries):
    features = json.loads(Path(source).read_text())["features"]
    groups = defaultdict(list)
    for feature in features:
        groups[feature["properties"]["ADM0_A3"]].append(feature)
    units = {}
    for admin, group in groups.items():
        if len(group) < 2 or admin not in countries:
            continue
        country = countries[admin]["properties"]
        parent = ADMIN_CODES.get(admin, admin)
        for feature in group:
            properties = feature["properties"]
            unit = properties["SU_A3"]
            name = UNIT_NAMES.get(unit, properties["NAME_EN"] or properties["GEOUNIT"])
            main_unit = unit == admin or name == country["NAME_EN"]
            unit_id = parent if main_unit else f"unit-{unit}" if unit in countries else unit
            anchor = country if main_unit else properties
            row = units.setdefault(unit_id, [
                unit_id, [anchor["LABEL_X"], anchor["LABEL_Y"]], [], name, parent,
                not main_unit and parent in DISPLAY_PARENT,
            ])
            assert row[4] == parent
            row[2].extend(simplify_geometry(feature["geometry"]))
    for row in units.values():
        row[1] = label_coordinates(row[1], row[2])
    (ROOT / "assets/map-units.json").write_text(json.dumps(list(units.values()), ensure_ascii=False, separators=(",", ":")))


def main(source, units_source=None):
    natural_earth = json.loads(Path(source).read_text())["features"]
    country_regions = {
        code: region for region, (_, codes) in CONTINENTS.items() for code in codes.split()
    }
    by_code = {f["properties"]["ADM0_A3"]: f for f in natural_earth}
    assert len(country_regions) == 195
    geography, catalog, features = [], [], []
    for data_code, feature in by_code.items():
        code = ADMIN_CODES.get(data_code, data_code)
        properties = feature["properties"]
        region = country_regions.get(code, properties["CONTINENT"].lower().replace(" ", "-"))
        coordinate = [properties["LABEL_X"], properties["LABEL_Y"]]
        simplified = simplify_geometry(feature["geometry"])
        features.append((code, simplified, region))
        geography.append([code, label_coordinates(coordinate, simplified), simplified,
                          UNIT_NAMES.get(code, properties["NAME_EN"] or properties["NAME"])])
        if code in country_regions:
            name, *aliases = NAMES.get(code, (properties["NAME_EN"],))
            catalog.append({
                "id": code, "name": name, "region": region, "aliases": aliases,
                "population": properties["POP_EST"],
            })
    assert {country["id"] for country in catalog} == set(country_regions)
    catalog.sort(key=lambda country: (country["region"], -country["population"]))
    for region, first_codes in INTRO_ORDER.items():
        priority = first_codes.split()
        catalog.sort(key=lambda country: priority.index(country["id"]) if country["id"] in priority else len(priority))
    for country in catalog:
        del country["population"]

    deck_text = ",\n".join("  " + json.dumps(row, ensure_ascii=False) for row in catalog)
    (ROOT / "catalog.js").write_text(f"export const countries = [\n{deck_text}\n]\n")
    (ROOT / "assets/geography.json").write_text(json.dumps(geography, separators=(",", ":")))
    write_visuals(features)
    if units_source:
        write_map_units(units_source, by_code)


if __name__ == "__main__":
    main(*sys.argv[1:3])
