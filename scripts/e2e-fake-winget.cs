// winget DE TESTE, usado só por scripts/e2e-main.cjs. NÃO faz parte do app e nunca é empacotado nem instalado.
// O roteiro compila este arquivo para uma pasta temporária, aponta o LOCALAPPDATA do teste para ela e deixa o Mago rodar o seu
// processo de verdade (a mesma classe que roda o winget real), sem instalar nada no Windows do usuário.
//
// Comportamento (o formato da saída imita o do winget 1.29; as frases de resultado são as do arquivo de recursos dele):
//   "upgrade --source winget --disable-interactivity"   -> tabela dos programas que ainda "têm atualização";
//   "upgrade --all ..."                                  -> um bloco por programa, com o cabeçalho "(n/N) Found ...";
//   "upgrade --id <id> --exact ..."                      -> só aquele programa, SEM o "(n/N)" (como o winget faz com um programa isolado);
// Cada chamada é escrita em calls.log. Estado em state.txt (ids "atualizados"). Fake.Gamma sempre falha (código 1603).
// Fake.Delta só atualiza se receber --accept-package-agreements; sem ele, escreve "Package agreements were not agreed to.
// Operation cancelled." e não atualiza. Fake.Epsilon só existe se houver um arquivo extra.txt ao lado deste programa (o roteiro o
// cria no meio do teste, para ter um programa que sempre atualiza sem mexer nas contas dos testes anteriores).
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;

static class FakeWinget
{
    static string Dir() { return AppDomain.CurrentDomain.BaseDirectory; }

    static string[][] AllPackages()
    {
        var list = new List<string[]>
        {
            new[] { "Fake Alpha", "Fake.Alpha", "1.0.0", "2.0.0" },
            new[] { "Fake Beta", "Fake.Beta", "3.1", "3.2" },
            new[] { "Fake Gamma", "Fake.Gamma", "0.9", "1.0" },
            new[] { "Fake Delta", "Fake.Delta", "5", "6" }
        };
        if (File.Exists(Path.Combine(Dir(), "extra.txt"))) list.Add(new[] { "Fake Epsilon", "Fake.Epsilon", "7.0", "8.0" });
        return list.ToArray();
    }

    static string[][] Pending()
    {
        string state = Path.Combine(Dir(), "state.txt");
        string done = File.Exists(state) ? File.ReadAllText(state) : "";
        var finished = done.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
        return AllPackages().Where(p => !finished.Contains(p[1])).ToArray();
    }

    static int Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        File.AppendAllText(Path.Combine(Dir(), "calls.log"), string.Join(" ", args) + "\n");
        var pending = Pending();
        bool all = args.Contains("--all");
        bool accept = args.Contains("--accept-package-agreements");
        string only = null;
        for (int i = 0; i < args.Length - 1; i++) if (args[i] == "--id") only = args[i + 1];

        if (!all && only == null)
        {
            if (pending.Length == 0)
            {
                Console.WriteLine("No installed package found matching input criteria.");
                return unchecked((int)0x8A150014);
            }
            Console.WriteLine("Name".PadRight(34) + "Id".PadRight(20) + "Version".PadRight(12) + "Available");
            Console.WriteLine(new string('-', 80));
            foreach (var p in pending) Console.WriteLine(p[0].PadRight(34) + p[1].PadRight(20) + p[2].PadRight(12) + p[3]);
            Console.WriteLine(pending.Length + " upgrades available.");
            return 0;
        }

        // um programa só (--id): o winget não numera o programa; "--all": "(n/N)" antes de cada um
        var targets = only != null ? pending.Where(p => p[1] == only).ToArray() : pending;
        if (only != null && !args.Contains("--exact")) targets = new string[0][]; // o Mago sempre manda --exact; sem ele o teste recusa
        if (only != null && targets.Length == 0)
        {
            Console.WriteLine("No installed package found matching input criteria.");
            return unchecked((int)0x8A150014);
        }

        int failures = 0;
        for (int i = 0; i < targets.Length; i++)
        {
            var p = targets[i];
            string prefix = only != null ? "" : "(" + (i + 1) + "/" + targets.Length + ") ";
            Console.WriteLine(prefix + "Found " + p[0] + " [" + p[1] + "] Version " + p[3]);
            Console.WriteLine("This application is licensed to you by its owner.");
            Console.WriteLine("Microsoft is not responsible for, nor does it grant any licenses to, third-party packages.");
            if (p[1] == "Fake.Delta" && !accept)
            {
                Console.WriteLine("Package agreements were not agreed to. Operation cancelled.");
                failures++;
                continue;
            }
            Console.WriteLine("Downloading https://example.invalid/" + p[1] + ".exe");
            Console.Write("  ██████████▒▒▒▒▒▒▒▒▒▒  1.00 MB / 2.00 MB\r");
            Thread.Sleep(500);
            Console.Write("  ████████████████████  2.00 MB / 2.00 MB\r\n");
            Console.WriteLine("Successfully verified installer hash");
            Console.WriteLine("Starting package install...");
            Thread.Sleep(900);
            if (p[1] == "Fake.Gamma")
            {
                Console.WriteLine("Installer failed with exit code: 1603");
                failures++;
                continue;
            }
            Console.WriteLine("Successfully installed");
            File.AppendAllText(Path.Combine(Dir(), "state.txt"), p[1] + "\n");
        }
        return failures > 0 ? 1 : 0;
    }
}
