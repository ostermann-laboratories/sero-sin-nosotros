// Pruebas del SDK, sin red: node --test pruebas.mjs.
import assert from "node:assert/strict";
import test from "node:test";
import * as sero from "./versiones/1.0.0/sero-pay.mjs";

const DIR = "0x7a3c91e04b5d2f8a6c0e9b1d3f5a7c9e2b4d6f81";
const CONTRATO = "0xc872fcbc4df48187454798ebc94176a258832f4d";
const TEMA = "0x101bbd0b71609893cf7095fdbebe9b6e9e097866134ccb8d28e9ce3d309b14e4";
const TX = `0x${"ab".repeat(32)}`;
const tema = (dir) => `0x${dir.slice(2).padStart(64, "0")}`;

// La red y la pasarela, simuladas: un pago de `centavos` para `orden`, incluido en `bloque`.
function red(orden, { centavos = 1650, bloque = 1000, destino = DIR, huella = orden.huella, estado = "0x1" } = {}) {
  const wei = (BigInt(centavos) * 10n ** 16n).toString(16).padStart(64, "0");
  const log = { address: CONTRATO, topics: [TEMA, `0x${huella}${"0".repeat(16)}`, tema(`0x${"1".repeat(40)}`), tema(destino)], data: `0x${wei}`, blockNumber: `0x${bloque.toString(16)}` };
  globalThis.fetch = async (url, opciones) => {
    const cuerpo = JSON.parse(opciones.body);
    const responder = (datos) => ({ status: 200, json: async () => datos });
    if (String(url).includes("/api/pagos/estado")) return responder({ ok: true, pagos: { [orden.huella]: [{ tx: TX, destino }] } });
    if (cuerpo.method === "eth_getTransactionReceipt") return responder({ result: { status: estado, blockNumber: log.blockNumber, logs: [log] } });
    return responder({ result: "0x0" });
  };
}

const orden = () => sero.crearOrden({ direccion: DIR, monto: "16.50", orden: "A-1043" });

test("keccak-256 es el de Ethereum", () => {
  assert.equal(sero.keccak256(""), "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470");
});

test("los montos se cuentan en centavos, sin errores de coma flotante", () => {
  const o = sero.crearOrden({ direccion: DIR, productos: [{ nombre: "a", precio: "0.10", cantidad: 3 }, { nombre: "b", precio: 0.7 }] });
  assert.equal(o.total, "1.00");
  for (const monto of ["1,234", "-5", "abc", "0.99"]) assert.throws(() => sero.crearOrden({ direccion: DIR, monto }));
  assert.throws(() => sero.crearOrden({ direccion: "0x123", monto: "5" }));
});

test("sin referencia, cada orden es distinta; con la misma referencia, la misma", () => {
  assert.equal(orden().huella, orden().huella);
  const libre = () => sero.crearOrden({ direccion: DIR, monto: "16.50" }).huella;
  assert.notEqual(libre(), libre());
});

test("un pago exacto se reconoce", async () => {
  const o = orden();
  red(o);
  const recibo = await sero.consultarPago(o);
  assert.equal(recibo?.referencia, TX);
  assert.equal(recibo.monto, "16.50");
});

test("no se acepta otro monto, otro destino, otra orden ni una transacción fallida", async () => {
  for (const mal of [{ centavos: 1649 }, { destino: `0x${"2".repeat(40)}` }, { huella: "0".repeat(48) }, { estado: "0x0" }]) {
    const o = orden();
    red(o, mal);
    assert.equal(await sero.consultarPago(o), null, JSON.stringify(mal));
  }
});

test("con `desde`, un pago anterior no cuenta (referencia repetida)", async () => {
  const o = orden();
  red(o, { bloque: 1000 });
  const corte = new AbortController();
  setTimeout(() => corte.abort(), 150);
  await assert.rejects(sero.esperarPago(o, { desde: 2000, intervalo: 30, senal: corte.signal }), { codigo: "cancelado" });
  assert.equal((await sero.esperarPago(o, { desde: 900 })).bloque, 1000);
});

test("la suscripción de un mes es siempre la misma orden mientras no cambie el plan", () => {
  const mes = (precio, periodo = "2026-12") => sero.ordenDeSuscripcion({ direccion: DIR, plan: { id: "club", nombre: "Club", precio }, cliente: "c1", periodo }).huella;
  assert.equal(mes("12"), mes("12"));
  assert.notEqual(mes("12"), mes("12", "2027-01"));
  assert.notEqual(mes("12"), mes("13")); // documentado: cambiar precio solo al empezar un mes
});
