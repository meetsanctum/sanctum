// The test kit's `createTestStorage`, over the box's own database. A box has
// one, which its app's migrations have made by now. Every test gets it empty.

import { box } from "../../../../packages/app-sdk/dist/box-host.js";

const rows = (sql) => box.query(sql, [], "all").rows;

function empty() {
  if (box.inTransaction()) box.query("ROLLBACK", [], "run");
  const tables = rows(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_\\_%' ESCAPE '\\'",
  );
  box.query("BEGIN", [], "run");
  // A row others point at goes once they have.
  let left = tables.flat();
  while (left.length) {
    const before = left.length;
    let refusal;
    left = left.filter((table) => {
      try {
        box.query(`DELETE FROM "${table}"`, [], "run");
        return false;
      } catch (error) {
        refusal = error;
        return true;
      }
    });
    if (left.length === before) throw refusal;
  }
  box.query("COMMIT", [], "run");
}

let lastOne;

export function createTestStorage() {
  empty();
  const own = (lastOne = {});
  return {
    async query({ sql, params, method }) {
      if (own !== lastOne) throw new Error("Another test has the database");
      return box.query(sql, params, method);
    },
    close() {},
  };
}
