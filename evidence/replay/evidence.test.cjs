const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const { offline, inspect, verify, archive, rows } = require("./check.cjs");
test("all eight archived results bind the recorded events and return values", () =>
  assert.equal(offline().length, 8));
test("altered result commitment, event and missing evidence fail", () => {
  const row = rows[2],
    a = archive[row.hash];
  assert.throws(
    () => inspect(row, { ...a, preimage: archive[rows[7].hash].preimage }),
    /commitment/,
  );
  const bad = structuredClone(row);
  bad.events[0].data.amount = "20000000";
  assert.throws(() => inspect(bad, a));
  assert.throws(() => inspect(row, { ...a, result: "" }));
});
test("no network in offline mode", async () =>
  assert.equal(
    await verify(rows[0], "--offline", () => assert.fail()),
    "snapshot",
  ));
test("expired RPC and missing Horizon do not count as verified", async () => {
  for (const row of rows) {
    const calls = [];
    assert.equal(
      await verify(row, "--auto", async (url, body) => {
        calls.push(url);
        return body ? { result: { status: "NOT_FOUND" } } : null;
      }),
      "unavailable",
    );
    assert.equal(
      calls[1],
      "https://horizon-testnet.stellar.org/transactions/" + row.hash,
    );
  }
});
test("failed RPC transaction cannot be overwritten by Horizon", async () => {
  let count = 0;
  await assert.rejects(
    verify(rows[0], "--auto", async () => {
      count++;
      return { result: { status: "FAILED" } };
    }),
  );
  assert.equal(count, 1);
});
test("mismatched Horizon result is rejected", async () => {
  const row = rows[0];
  await assert.rejects(
    verify(row, "--auto", async (_, body) =>
      body
        ? { result: { status: "NOT_FOUND" } }
        : {
            successful: true,
            hash: row.hash,
            created_at: row.utc,
            ledger: row.ledger,
            result_xdr: archive[rows[1].hash].result,
          },
    ),
  );
});
const html = path.join(__dirname, "Keo.html");
test(
  "replay data matches the archive when original HTML is present",
  { skip: fs.existsSync(html) ? false : "Keo.html is not in this folder" },
  () =>
    assert.deepEqual(
      JSON.parse(
        fs
          .readFileSync(html, "utf8")
          .split("const records=")[1]
          .split(";\nconst steps=")[0],
      ),
      rows,
    ),
);
if (process.argv.includes("--live-fallback"))
  test("RPC expired, real Horizon, eight full verifications", async () => {
    for (const row of rows)
      assert.equal(
        await verify(row, "--auto", async (url, body) => {
          if (body) return { result: { status: "NOT_FOUND" } };
          const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
          assert.equal(r.status, 200);
          return r.json();
        }),
        "horizon",
      );
  });
