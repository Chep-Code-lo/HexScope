using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;

// This optional probe is only called for a process launched by profile-memory.
// It never changes display scaling, system settings, focus or the z-order.
public static class HexScopeBenchmarkWindow
{
    [StructLayout(LayoutKind.Sequential)]
    private struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint id);
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool GetWindowRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool GetClientRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int w, int h, uint flags);
    [DllImport("user32.dll")]
    private static extern uint GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll")]
    private static extern int GetSystemMetrics(int index);

    public static int[] Measure(Process process, int width, int height, bool resize)
    {
        process.Refresh();
        IntPtr window = process.MainWindowHandle;
        uint owner;
        if (process.HasExited || window == IntPtr.Zero ||
            GetWindowThreadProcessId(window, out owner) == 0 || owner != (uint)process.Id)
            throw new InvalidOperationException("Benchmark window is unavailable");
        int screenWidth = GetSystemMetrics(0), screenHeight = GetSystemMetrics(1);
        if (resize) {
            if (width > screenWidth || height > screenHeight)
                throw new InvalidOperationException("Benchmark window exceeds the primary screen");
            const uint SWP_NOZORDER = 0x0004, SWP_NOACTIVATE = 0x0010;
            if (!SetWindowPos(window, IntPtr.Zero, (screenWidth - width) / 2,
                (screenHeight - height) / 2, width, height, SWP_NOZORDER | SWP_NOACTIVATE))
                throw new Win32Exception();
        }
        Rect rect, client;
        if (!GetWindowRect(window, out rect)) throw new Win32Exception();
        if (!GetClientRect(window, out client)) throw new Win32Exception();
        return new int[] {rect.Right - rect.Left, rect.Bottom - rect.Top,
            (int)GetDpiForWindow(window), screenWidth, screenHeight,
            client.Right - client.Left, client.Bottom - client.Top};
    }
}
