const fs = require("node:fs"),
  assert = require("node:assert/strict"),
  path = require("node:path");
const {
  xdr,
  hash,
  Networks,
  TransactionBuilder,
  Address,
  StrKey,
  scValToNative: n,
  Keypair,
} = require(
  require.resolve("@stellar/stellar-sdk", {
    paths: [__dirname, process.cwd()],
  }),
);
const fmt = (x) =>
  JSON.stringify(x, (_, v) => (typeof v === "bigint" ? String(v) : v), 2);
const sha = (x) => Buffer.from(hash(x)).toString("hex");
const load = (file) =>
  JSON.parse(fs.readFileSync(path.join(__dirname, file + ".json"), "utf8"));
const archive = load("archive"),
  rows = load("verified"),
  index = load("index");
const pin = "598a7ae090278ecea7a0ae86f8591d406879bf44be13bc41a264e9e3082f11d2";
const horizon = "https://horizon-testnet.stellar.org",
  rpc = "https://soroban-testnet.stellar.org";
function decode(e) {
  return {
    contract: StrKey.encodeContract(e.contractId.value),
    topics: e.body.v0.topics.map((v) => n(v)),
    data: n(e.body.v0.data),
  };
}
function inspect(row, a) {
  assert.equal(a.ledger, row.ledger);
  assert.equal(a.utc, row.utc);
  const res = xdr.TransactionResult.fromXDR(a.result, "base64").result;
  assert.equal(res.type, "txSuccess");
  assert.equal(res.results.length, 1);
  const ok = res.results[0].tr.invokeHostFunctionResult;
  assert.equal(ok.type, "invokeHostFunctionSuccess");
  const p = xdr.InvokeHostFunctionSuccessPreImage.fromXDR(a.preimage, "base64");
  assert.equal(
    sha(p.toXDR()),
    Buffer.from(ok.success.value).toString("hex"),
    "event commitment mismatch",
  );
  const events = p.events.map(decode);
  assert.deepEqual(JSON.parse(fmt(events)), row.events);
  if (row.call === "release") assert.equal(n(p.returnValue), 10000000n);
  return { ...row, events };
}
function envelope(row, a, encoded) {
  assert.equal(
    sha(Buffer.from(encoded, "base64")),
    a.envelopeSha256,
    "envelope changed",
  );
  const tx = TransactionBuilder.fromXDR(encoded, Networks.TESTNET);
  assert.equal(Buffer.from(tx.hash()).toString("hex"), row.hash);
  assert.equal(tx.signatures.length, 1);
  assert(
    Keypair.fromPublicKey(tx.source).verify(
      tx.hash(),
      tx.signatures[0].signature.value,
    ),
  );
  assert.equal(tx.operations.length, 1);
  const op = tx.operations[0],
    f = op.func.invokeContract;
  assert.equal(op.auth.length, 1);
  const auth = op.auth[0],
    cred = auth.credentials;
  assert.equal(
    Address.fromScAddress((cred.addressV2 || cred.address).address).toString(),
    row.signer,
  );
  assert.equal(
    auth.rootInvocation.function.contractFn.toXDR("base64"),
    f.toXDR("base64"),
  );
  assert.equal(
    Address.fromScAddress(f.contractAddress).toString(),
    row.contract,
  );
  assert.equal(Buffer.from(f.functionName.bytes).toString(), row.call);
  assert.deepEqual(JSON.parse(fmt(f.args.map((x) => n(x)))), row.args);
}
function validate(rows) {
  const [a, b, c, d, e, f, g, h] = rows;
  const { recipient: N, organizer: D, token } = a.args[0],
    T = c.args[0];
  assert.deepEqual(
    rows.map((x) => x.call),
    [
      "accept",
      "create",
      "transfer",
      "release",
      "release",
      "transfer",
      "release",
      "transfer",
    ],
  );
  assert.deepEqual(
    rows.map((x) => x.signer),
    [N, D, T, D, N, T, T, D],
  );
  assert.deepEqual(a.args, b.args);
  assert.equal(a.contract, b.contract);
  assert.deepEqual(a.events[0].data.digest, b.events[0].data.digest);
  assert.deepEqual(a.events[0].topics, ["accepted", N, D]);
  assert.deepEqual(b.events[0].topics, ["created", d.contract, D, N]);
  assert(a.ledger < b.ledger && b.ledger < c.ledger);
  assert(Date.parse(d.utc) / 1000 < Number(a.args[0].deadline));
  assert(Date.parse(e.utc) / 1000 > 1797937200);
  for (const [pay, out, to, count, total, id] of [
    [c, d, N, 1, 10000000n, 1n],
    [h, e, N, 1, 10000000n, 1n],
    [f, g, D, 2, 35000000n, 2n],
  ]) {
    const [sent] = pay.events,
      [received, release] = out.events;
    assert(pay.ledger < out.ledger);
    assert.equal(pay.contract, token);
    assert.equal(sent.contract, token);
    assert.equal(received.contract, token);
    assert.deepEqual(sent.topics.slice(0, 3), [
      "transfer",
      pay.signer,
      out.contract,
    ]);
    assert.equal(sent.data.amount, 10000000n);
    assert.equal(sent.data.to_muxed_id, id);
    assert.deepEqual(received.topics, [
      "transfer",
      out.contract,
      to,
      sent.topics[3],
    ]);
    assert.equal(received.data, sent.data.amount);
    assert.equal(release.contract, out.contract);
    assert.deepEqual(release.topics, ["released", to]);
    assert.deepEqual(release.data, {
      amount: received.data,
      caller: out.signer,
      payouts: count,
      total,
    });
  }
}
function offline() {
  assert.equal(rows.length, 8);
  assert.equal(
    sha(fmt([index, rows, archive])),
    pin,
    "evidence bundle differs from recorded snapshot",
  );
  assert.deepEqual(
    Object.entries(index),
    rows.map((t) => [t.name, t.hash]),
  );
  assert.deepEqual(
    Object.keys(archive),
    rows.map((t) => t.hash),
  );
  validate(rows.map((t) => inspect(t, archive[t.hash])));
  return rows;
}
async function request(url, body) {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(12000),
    redirect: "error",
    ...(body && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  if (r.status === 404 || r.status === 429 || r.status >= 500) return null;
  if (!r.ok) throw Error("HTTP " + r.status);
  return r.json();
}
async function lookup(row, source, get = request) {
  const h = row.hash,
    a = archive[h];
  let response;
  try {
    response =
      source === "rpc"
        ? await get(rpc, {
            jsonrpc: "2.0",
            id: 1,
            method: "getTransaction",
            params: { hash: h },
          })
        : await get(horizon + "/transactions/" + h);
  } catch (e) {
    if (e.name === "TimeoutError" || e.message === "fetch failed") return false;
    throw e;
  }
  if (response === null) return false;
  if (source === "rpc") {
    if (response.error) return false;
    const r = response.result;
    if (r.status === "NOT_FOUND") return false;
    assert.equal(r.status, "SUCCESS");
    assert.equal(r.txHash, h);
    assert.equal(r.ledger, row.ledger);
    assert.equal(new Date(r.createdAt * 1000).toISOString(), row.utc);
    assert.equal(r.resultXdr, a.result);
    envelope(row, a, r.envelopeXdr);
  } else {
    assert.equal(response.successful, true);
    assert.equal(response.hash, h);
    assert.equal(response.ledger, row.ledger);
    assert.equal(new Date(response.created_at).toISOString(), row.utc);
    assert.equal(response.result_xdr, a.result);
    envelope(row, a, response.envelope_xdr);
  }
  return true;
}
async function verify(row, mode, get) {
  if (mode === "--offline") return "snapshot";
  if (mode !== "--horizon" && (await lookup(row, "rpc", get))) return "rpc";
  if (mode !== "--rpc" && (await lookup(row, "horizon", get))) return "horizon";
  return "unavailable";
}
async function main() {
  const mode = process.argv[2] || "--auto";
  assert(
    ["--offline", "--auto", "--horizon", "--rpc"].includes(mode) &&
      process.argv.length <= 3,
    "Use --offline, --auto, --horizon or --rpc",
  );
  offline();
  let missing = 0,
    failed = 0;
  for (const row of rows) {
    try {
      const source = await verify(row, mode);
      if (source === "unavailable") missing++;
      console.error(row.name, row.hash.slice(0, 8), source);
    } catch (e) {
      failed++;
      console.error(row.name, "CHECK FAILED", e.message.slice(0, 130));
    }
  }
  console.error(
    "Archive checks passed for 8/8.",
    mode === "--offline"
      ? "Offline only. No live confirmation."
      : "Live confirmations " +
          (8 - missing - failed) +
          "/8 at " +
          new Date().toISOString() +
          ". Unavailable " +
          missing +
          ". Failed " +
          failed +
          ".",
  );
  process.exitCode = failed ? 1 : missing ? 2 : 0;
  if (!process.exitCode) console.log(fmt(rows));
}
module.exports = { offline, inspect, verify, envelope, archive, rows };
if (require.main === module)
  main().catch((e) => {
    console.error(e.message.slice(0, 150));
    process.exitCode = 1;
  });
