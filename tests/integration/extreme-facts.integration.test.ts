import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PowerShellRunner } from '../../src/main/scan/runner';
import { parseScriptResult } from '../../src/main/actions/script-result';
import { parseFacts } from '../../src/main/extreme/facts';
import { choosePlaybook } from '../../src/shared/extreme-recipe';

const scriptsDir = path.resolve(import.meta.dirname, '..', '..', 'resources', 'scripts');

/** Lê este PC pelo MESMO caminho do app (runner com hash conferido), só leitura. */
describe.skipIf(process.platform !== 'win32')('extreme-facts.ps1 pelo runner do app (somente leitura)', () => {
  it('devolve o build, o tipo de PC, a RAM e as listas, e o build escolhe um ReviOS (ou nenhum)', async () => {
    const runner = new PowerShellRunner({ scriptsDir, hashes: __SCRIPT_HASHES__ });
    const { json } = await runner.run('extreme-facts.ps1', { args: ['-Mode', 'check'], timeoutMs: 60_000 });
    const parsed = parseScriptResult(json);
    expect(parsed?.ok, JSON.stringify(json).slice(0, 300)).toBe(true);
    const facts = parseFacts(parsed?.state);
    expect(facts).not.toBeNull();
    expect(facts!.build).toBeGreaterThan(10_000);
    expect(typeof facts!.portable).toBe('boolean');
    expect(facts!.ramGB).toBeGreaterThan(1);
    expect(Array.isArray(facts!.otherBrowsers)).toBe(true);
    expect(['26.04', '26.10', null]).toContain(choosePlaybook(facts!.build));
  });
});
