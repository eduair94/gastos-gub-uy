import assert from "node:assert/strict";
import { contractIdCandidates } from "../../app/server/utils/contract-id";

const id = "adjudicacion-1210976";
assert.deepEqual(contractIdCandidates(id), [id], "la dirección buena cuesta una sola consulta");
for (const pasted of [`${id},`, `${id}).`, `${id} `, `${id}»`, "ADJUDICACION-1210976"]) {
  assert.ok(contractIdCandidates(pasted).includes(id), pasted);
}
// El número que muestra Compras Estatales, y el ocid: primero la adjudicación, después el llamado.
assert.deepEqual(contractIdCandidates("1210976"), ["1210976", id, "llamado-1210976"]);
assert.deepEqual(contractIdCandidates("ocds-yfs5dr-a37489").slice(1), ["adjudicacion-a37489", "llamado-a37489"]);
// Un _id de Mongo y las demás etapas pasan tal cual.
assert.deepEqual(contractIdCandidates("68e482427a212c4782fdc1c9"), ["68e482427a212c4782fdc1c9"]);
assert.deepEqual(contractIdCandidates("111111111111111111111111"), ["111111111111111111111111"]);
assert.deepEqual(contractIdCandidates("aclar_llamado-444360-2"), ["aclar_llamado-444360-2"]);

console.log("contract-id: OK");
