PRODUCTS = (
    ("japan-sakura", "Japan Sakura Edition", "Japan", "2024", "Special edition", "japan", 149900, "SAKURA", (12, 8)),
    ("barcelona-edition", "Barcelona Edition", "Barcelona", "2011", "Special edition", "barca", 159900, "BARCELONA", (10, 0)),
    ("manchester-united-1999", "Manchester United", "Manchester United", "1999", "Home", "united", 149900, "UNITED", (5, 6)),
    ("real-madrid-2002", "Real Madrid", "Real Madrid", "2002", "Home", "madrid", 149900, "MADRID", (4, 5)),
    ("barcelona-2011", "Barcelona Home", "Barcelona", "2011", "Home", "barcelona", 149900, "BARCA-HOME", (7, 5)),
    ("ac-milan-2007", "AC Milan", "AC Milan", "2007", "Home", "milan", 149900, "MILAN", (3, 4)),
    ("liverpool-2005", "Liverpool", "Liverpool", "2005", "Home", "liverpool", 149900, "LIVERPOOL", (4, 4)),
    ("inter-milan-2010", "Inter Milan", "Inter Milan", "2010", "Home", "inter", 149900, "INTER", (5, 5)),
    ("arsenal-2004", "Arsenal", "Arsenal", "2004", "Home", "arsenal", 149900, "ARSENAL", (6, 4)),
    ("juventus-1997", "Juventus", "Juventus", "1997", "Home", "juventus", 149900, "JUVENTUS", (5, 1)),
)

COLLECTIONS = (
    ("japan-sakura", "Japan", "Sakura Edition. Football meets heritage.",
     "A collection shaped by the cherry blossom and Japan’s football culture.", "japan", ("japan-sakura",)),
    ("barcelona", "Barcelona", "More than a club.",
     "The colours, football and memories that shaped a club and its city.", "barca", ("barcelona-edition", "barcelona-2011")),
)


def seed(tx):
    for slug, name, team, season, kit, image, price, prefix, quantities in PRODUCTS:
        product_added = tx.execute(
            "INSERT INTO products VALUES (?, ?, ?, ?, ?, ?, ?, 'published') ON CONFLICT (slug) DO NOTHING",
            (slug, name, team, season, kit, f"{team} · {season} {kit.lower()} jersey.", f"/static/assets/{image}.jpeg"),
        ).rowcount
        if not product_added:
            continue
        for size, amount in zip(("M", "L"), quantities):
            sku = f"{prefix}-{size}"
            tx.execute("INSERT INTO stock VALUES (?, ?, ?, ?, ?) ON CONFLICT (sku) DO NOTHING",
                       (sku, name, size, price, amount))
            tx.execute("INSERT INTO product_variants (sku, product_slug) VALUES (?, ?)", (sku, slug))
    for slug, name, synopsis, story, image, products in COLLECTIONS:
        collection_added = tx.execute(
            "INSERT INTO collections VALUES (?, ?, ?, ?, ?, 'published') ON CONFLICT (slug) DO NOTHING",
            (slug, name, synopsis, story, f"/static/assets/{image}.jpeg"),
        ).rowcount
        if collection_added:
            for position, product in enumerate(products):
                tx.execute("INSERT INTO collection_products VALUES (?, ?, ?)", (slug, product, position))
