-- A child's own list opened at the wall with no PIN (BURROW_WALL_CHILD_NO_PIN=1). Such a
-- session may read and tick her list and read her shop; spending, the parents' editor,
-- calendar adds and every other wall write still need a PIN session (pin.ts wallActor).
ALTER TABLE tasks_wall_sessions ADD COLUMN pinless INTEGER NOT NULL DEFAULT 0 CHECK(pinless IN (0,1));
