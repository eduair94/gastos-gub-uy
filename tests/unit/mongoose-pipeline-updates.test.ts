/**
 * Mongoose 9 rechaza un update con pipeline si la llamada no trae `updatePipeline: true`.
 * El tipo acepta la llamada y el error sale recién en ejecución, dentro de un job nocturno.
 *
 * Run: npx tsx tests/unit/mongoose-pipeline-updates.test.ts
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const METHODS = new Set(["updateOne", "updateMany", "findOneAndUpdate", "findByIdAndUpdate"]);
const ROOTS = ["src", "shared", "scripts", "app/server"];

/** Un modelo se escribe en PascalCase. El driver nativo acepta el pipeline sin la opción. */
const isModel = (receiver: string): boolean => /^[A-Z]/.test(receiver) && !/\.collection\b/.test(receiver);

export function missingOption(file: string, source: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
      && METHODS.has(node.expression.name.text)
      && node.arguments[1] && ts.isArrayLiteralExpression(node.arguments[1])
      && isModel(node.expression.expression.getText())
      && !/updatePipeline:\s*true/.test(node.arguments[2]?.getText() ?? "")) {
      found.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : tsFiles(path);
    return name.endsWith(".ts") ? [path] : [];
  });
}

// El detector ve la forma rota y deja pasar las dos correctas.
assert.equal(missingOption("a.ts", "M.updateMany({}, [{ $set: { a: 1 } }]);").length, 1);
assert.equal(missingOption("a.ts", "M.updateMany({}, [{ $set: { a: 1 } }], { updatePipeline: true });").length, 0);
assert.equal(missingOption("a.ts", "M.collection.updateMany({}, [{ $set: { a: 1 } }]);").length, 0);
assert.equal(missingOption("a.ts", "M.updateMany({}, { $set: { a: 1 } });").length, 0);

const broken = ROOTS.flatMap(tsFiles).flatMap((file) => missingOption(file, readFileSync(file, "utf8")));
assert.deepEqual(broken, [], `updates con pipeline sin { updatePipeline: true }:\n${broken.join("\n")}`);

console.log("mongoose-pipeline-updates: OK");
