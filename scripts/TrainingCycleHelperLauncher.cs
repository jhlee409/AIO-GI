using System;
using System.Diagnostics;
using System.IO;
using System.Text;

// Task Scheduler starts this Windows GUI executable. Both the PowerShell
// launcher and its Node child can run without a console or a terminal tab.
internal static class TrainingCycleHelperLauncher
{
    private static string Quote(string value)
    {
        if (value.IndexOfAny(new[] { '"', '\r', '\n', '\0' }) >= 0 || value.EndsWith("\\", StringComparison.Ordinal))
            throw new ArgumentException("Invalid helper launch argument.");
        return "\"" + value + "\"";
    }

    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length != 5) return 2;
        string script = args[1];
        if (!Path.IsPathRooted(args[0]) || !Path.IsPathRooted(script) || !Path.IsPathRooted(args[4]) ||
            !File.Exists(args[0]) || !File.Exists(script) || !File.Exists(args[4]) ||
            !string.Equals(Path.GetFileName(script), "Start-TrainingCycleHelper.ps1", StringComparison.OrdinalIgnoreCase)) return 2;

        string project = Path.GetDirectoryName(Path.GetDirectoryName(script));
        string logs = Path.Combine(project, ".local", "training-cycle-helper");
        try
        {
            Directory.CreateDirectory(logs);
            string name = "launcher-" + DateTime.Now.ToString("yyyyMMdd-HHmmss-fff") + ".log";
            using (var log = new StreamWriter(Path.Combine(logs, name), false, new UTF8Encoding(false)))
            {
                log.AutoFlush = true;
                var start = new ProcessStartInfo(args[0], "-NoProfile -NonInteractive -File " + Quote(script) +
                    " -AppOrigin " + Quote(args[2]) + " -ApiOrigin " + Quote(args[3]) + " -NodePath " + Quote(args[4]));
                start.WorkingDirectory = project;
                start.UseShellExecute = false;
                start.CreateNoWindow = true;
                start.WindowStyle = ProcessWindowStyle.Hidden;
                start.RedirectStandardOutput = true;
                start.RedirectStandardError = true;
                try
                {
                    using (var child = Process.Start(start))
                    {
                        if (child == null) throw new IOException("Helper launcher did not start.");
                        child.OutputDataReceived += (sender, line) => { if (line.Data != null) lock (log) log.WriteLine(line.Data); };
                        child.ErrorDataReceived += (sender, line) => { if (line.Data != null) lock (log) log.WriteLine(line.Data); };
                        child.BeginOutputReadLine();
                        child.BeginErrorReadLine();
                        child.WaitForExit();
                        log.WriteLine("Helper launcher exited with code " + child.ExitCode);
                        return child.ExitCode;
                    }
                }
                catch (Exception error)
                {
                    log.WriteLine(error.GetType().Name + ": " + error.Message);
                    return 1;
                }
            }
        }
        catch (IOException) { return 1; }
        catch (UnauthorizedAccessException) { return 1; }
    }
}
