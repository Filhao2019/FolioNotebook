import { randomUUID } from "node:crypto";
import { z } from "zod";
import { assert } from "../security.js";

/**
 * Private notebook collections: CRUD and notebook membership.
 */
export function collectionRoutes({ db, json, body, owned }) {
  const nameSchema = z.object({ name: z.string().trim().min(1).max(80) });
  return async function handle(req, res, path, user) {
    if (path[0] !== "collections") return false;
    if (path.length === 1 && req.method === "GET") {
      const links = db.all(
        "SELECT cn.collection_id,cn.notebook_id FROM collection_notebooks cn JOIN collections c ON c.id=cn.collection_id WHERE c.user_id=? ORDER BY cn.rowid",
        user,
      );
      return json(
        res,
        db
          .all(
            "SELECT id,name FROM collections WHERE user_id=? ORDER BY rowid",
            user,
          )
          .map((c) => ({
            ...c,
            notebookIds: links
              .filter((l) => l.collection_id === c.id)
              .map((l) => l.notebook_id),
          })),
      );
    }
    if (path.length === 1 && req.method === "POST") {
      const input = nameSchema.parse(await body(req));
      assert(
        db.get(
          "SELECT COUNT(*) AS count FROM collections WHERE user_id=?",
          user,
        ).count < 50,
        400,
        "Collection limit reached (50).",
      );
      const id = randomUUID();
      db.run(
        "INSERT INTO collections(id,user_id,name) VALUES(?,?,?)",
        id,
        user,
        input.name,
      );
      return json(res, { id }, 201);
    }
    const collection = db.get(
      "SELECT * FROM collections WHERE id=? AND user_id=?",
      path[1],
      user,
    );
    assert(collection, 404, "This item is unavailable.");
    if (path.length === 2 && req.method === "PATCH") {
      const input = nameSchema.parse(await body(req));
      db.run(
        "UPDATE collections SET name=? WHERE id=?",
        input.name,
        collection.id,
      );
      return json(res, { ok: true });
    }
    if (path.length === 2 && req.method === "DELETE") {
      db.run("DELETE FROM collections WHERE id=?", collection.id);
      return json(res, { ok: true });
    }
    if (path[2] === "notebooks" && path.length === 4 && req.method === "PUT") {
      const notebook = owned("notebooks", path[3], user, "view");
      db.run(
        "INSERT OR IGNORE INTO collection_notebooks(collection_id,notebook_id) VALUES(?,?)",
        collection.id,
        notebook.id,
      );
      return json(res, { ok: true });
    }
    if (
      path[2] === "notebooks" &&
      path.length === 4 &&
      req.method === "DELETE"
    ) {
      db.run(
        "DELETE FROM collection_notebooks WHERE collection_id=? AND notebook_id=?",
        collection.id,
        path[3],
      );
      return json(res, { ok: true });
    }
    return false;
  };
}
