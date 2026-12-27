using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;

// Windows' read-only Tool Help snapshot exposes parent PIDs without fetching
// command lines. Snapshot handles never cross the PowerShell boundary.
public static class HexScopeProcessSnapshot
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct Entry
    {
        public uint Size, Usage, Id;
        public UIntPtr Heap;
        public uint Module, Threads, Parent;
        public int Priority;
        public uint Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
        public string Name;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint id);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool Process32FirstW(IntPtr snapshot, ref Entry entry);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool Process32NextW(IntPtr snapshot, ref Entry entry);
    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr snapshot);

    public static Dictionary<int, int> Parents()
    {
        IntPtr handle = CreateToolhelp32Snapshot(2, 0); // TH32CS_SNAPPROCESS
        if (handle == new IntPtr(-1)) throw new Win32Exception();
        try
        {
            var parents = new Dictionary<int, int>();
            var entry = new Entry { Size = (uint)Marshal.SizeOf(typeof(Entry)) };
            if (!Process32FirstW(handle, ref entry)) throw new Win32Exception();
            do { parents[(int)entry.Id] = (int)entry.Parent; }
            while (Process32NextW(handle, ref entry));
            int error = Marshal.GetLastWin32Error();
            if (error != 18) throw new Win32Exception(error); // ERROR_NO_MORE_FILES
            return parents;
        }
        finally { CloseHandle(handle); }
    }

    // One process table read per tick. Looking up counters PID by PID with
    // GetProcessById forces .NET Framework to refresh the whole table each time.
    public static Dictionary<int, Process> Descendants(Dictionary<int, int> parents, int root)
    {
        var ids = new HashSet<int> { root };
        int count;
        do {
            count = ids.Count;
            foreach (var pair in parents)
                if (ids.Contains(pair.Value)) ids.Add(pair.Key);
        } while (ids.Count != count);
        var selected = new Dictionary<int, Process>();
        foreach (var process in Process.GetProcesses()) {
            if (ids.Contains(process.Id)) selected[process.Id] = process;
            else process.Dispose();
        }
        return selected;
    }
}
