namespace Conversa.Api.Configuration;

/// <summary>
/// Minimal .env reader for local development. The repository keeps secrets in the parent
/// directory's .env file; that file is only read, never copied into the project.
/// </summary>
public static class EnvFile
{
    public static void LoadIfPresent(string contentRootPath, string fileName = ".env")
    {
        foreach (var candidate in Candidates(contentRootPath, fileName))
        {
            if (!File.Exists(candidate))
            {
                continue;
            }

            foreach (var rawLine in File.ReadAllLines(candidate))
            {
                var line = rawLine.Trim();
                if (line.Length == 0 || line.StartsWith('#'))
                {
                    continue;
                }

                if (line.StartsWith("export ", StringComparison.Ordinal))
                {
                    line = line[7..].Trim();
                }

                var separator = line.IndexOf('=');
                if (separator <= 0)
                {
                    continue;
                }

                var key = line[..separator].Trim();
                var value = line[(separator + 1)..].Trim();

                if (value.Length >= 2 && value[0] == '"' && value[^1] == '"')
                {
                    value = value[1..^1];
                }
                else if (value.Length >= 2 && value[0] == '\'' && value[^1] == '\'')
                {
                    value = value[1..^1];
                }

                // Real environment variables always win over the file.
                if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable(key)))
                {
                    Environment.SetEnvironmentVariable(key, value);
                }
            }

            return;
        }
    }

    private static IEnumerable<string> Candidates(string contentRootPath, string fileName)
    {
        var explicitPath = Environment.GetEnvironmentVariable("CONVERSA_ENV_FILE");
        if (!string.IsNullOrWhiteSpace(explicitPath))
        {
            yield return explicitPath;
        }

        // api\.env -> repository root .env -> parent folder .env (first match wins).
        yield return Path.Combine(contentRootPath, fileName);

        var repositoryRoot = Path.GetFullPath(Path.Combine(contentRootPath, ".."));
        yield return Path.Combine(repositoryRoot, fileName);
        yield return Path.GetFullPath(Path.Combine(repositoryRoot, "..", fileName));
    }
}
