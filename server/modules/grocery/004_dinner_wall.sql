-- @no-transaction
--
-- Dinner may also be set at the kitchen wall (the KITCHEN door). `via` gains
-- 'wall'. SQLite cannot widen a CHECK in place, so the table is rebuilt with
-- every row kept as it was.

PRAGMA foreign_keys = OFF;

BEGIN IMMEDIATE;

CREATE TABLE grocery_dinners_new (
  day    TEXT PRIMARY KEY
           CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  dish   TEXT NOT NULL
           CHECK (length(dish) BETWEEN 1 AND 60 AND dish = trim(dish)),
  via    TEXT NOT NULL CHECK (via IN ('phone', 'voice', 'wall')),
  set_by TEXT NOT NULL REFERENCES users(id),
  set_at TEXT NOT NULL
);

INSERT INTO grocery_dinners_new (day, dish, via, set_by, set_at)
SELECT day, dish, via, set_by, set_at FROM grocery_dinners;

DROP TABLE grocery_dinners;
ALTER TABLE grocery_dinners_new RENAME TO grocery_dinners;

COMMIT;

PRAGMA foreign_keys = ON;
