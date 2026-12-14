using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Text;
using Windows.Gaming.Input;

namespace SillyLittleXboxGames.Xbox
{
    /// <summary>
    /// Reads native Xbox controllers via Windows.Gaming.Input and serializes them into
    /// W3C standard Gamepad API JSON snapshots for the hosted WebView2 game engine.
    /// </summary>
    internal sealed class NativeGamepadBridge : IDisposable
    {
        private const int MaxGamepads = 4;
        private const double TriggerThreshold = 0.35;
        private static readonly double StopwatchTicksPerMillisecond = Stopwatch.Frequency / 1000.0;

        private struct QuantizedGamepadState
        {
            public GamepadButtons Buttons;
            public double LeftX;
            public double LeftY;
            public double RightX;
            public double RightY;
            public double LeftTrigger;
            public double RightTrigger;
        }

        private readonly object _gamepadsLock = new object();
        private readonly List<Gamepad> _connectedGamepads = new List<Gamepad>(MaxGamepads);
        private readonly Gamepad[] _workingGamepads = new Gamepad[MaxGamepads];
        private readonly StringBuilder _builder = new StringBuilder(1024);
        private readonly QuantizedGamepadState[] _currentSnapshot = new QuantizedGamepadState[MaxGamepads];
        private readonly QuantizedGamepadState[] _lastSentSnapshot = new QuantizedGamepadState[MaxGamepads];
        private int _lastSentCount;
        private bool _hasLastSentSnapshot;
        private int _lastActiveGamepadIndex = -1;
        private bool _previousOverlayConfirmPressed;
        private readonly long[] _rumbleEndTicksBySlot = new long[MaxGamepads];
        private readonly Gamepad[] _rumbleTargetBySlot = new Gamepad[MaxGamepads];
        private bool _disposed;

        public NativeGamepadBridge()
        {
            Gamepad.GamepadAdded += OnGamepadAdded;
            Gamepad.GamepadRemoved += OnGamepadRemoved;

            IReadOnlyList<Gamepad> initial = Gamepad.Gamepads;
            lock (_gamepadsLock)
            {
                for (int i = 0; i < initial.Count; i++)
                {
                    Gamepad pad = initial[i];
                    if (pad != null && !_connectedGamepads.Contains(pad))
                    {
                        _connectedGamepads.Add(pad);
                    }
                }
            }
        }

        public void Dispose()
        {
            if (_disposed)
            {
                return;
            }

            _disposed = true;
            Gamepad.GamepadAdded -= OnGamepadAdded;
            Gamepad.GamepadRemoved -= OnGamepadRemoved;
            StopRumble();

            lock (_gamepadsLock)
            {
                _connectedGamepads.Clear();
            }

            for (int i = 0; i < _workingGamepads.Length; i++)
            {
                _workingGamepads[i] = null;
            }
        }

        public void ResetLastSent()
        {
            _hasLastSentSnapshot = false;
            _lastSentCount = 0;
        }

        public void ResetOverlayConfirmState()
        {
            _previousOverlayConfirmPressed = IsAnyGamepadButtonHeld(GamepadButtons.A);
        }

        public bool PollOverlayConfirmJustPressed()
        {
            bool currentlyPressed = IsAnyGamepadButtonHeld(GamepadButtons.A);
            bool justPressed = currentlyPressed && !_previousOverlayConfirmPressed;
            _previousOverlayConfirmPressed = currentlyPressed;
            return justPressed;
        }

        public string TryBuildStateJson()
        {
            int rawCount = CopyActiveGamepads(_workingGamepads);
            int count = 0;

            for (int i = 0; i < rawCount; i++)
            {
                GamepadReading reading;
                if (!TryGetReading(_workingGamepads[i], out reading))
                {
                    continue;
                }

                if (HasActiveInput(reading))
                {
                    _lastActiveGamepadIndex = count;
                }

                _currentSnapshot[count] = QuantizeReading(reading);
                count++;
            }

            bool changed = !_hasLastSentSnapshot || count != _lastSentCount;
            if (!changed)
            {
                for (int i = 0; i < count; i++)
                {
                    if (!StatesEqual(_currentSnapshot[i], _lastSentSnapshot[i]))
                    {
                        changed = true;
                        break;
                    }
                }
            }

            if (!changed)
            {
                return null;
            }

            _builder.Clear();
            _builder.Append("{\"type\":\"gamepad-state\",\"gamepads\":[");

            for (int i = 0; i < count; i++)
            {
                if (i > 0)
                {
                    _builder.Append(',');
                }

                QuantizedGamepadState state = _currentSnapshot[i];
                _lastSentSnapshot[i] = state;
                AppendGamepadJson(_builder, state);
            }

            _builder.Append("]}");

            _lastSentCount = count;
            _hasLastSentSnapshot = true;
            return _builder.ToString();
        }

        public void TriggerRumble(
            double durationMs,
            double weakMagnitude,
            double strongMagnitude,
            int? gamepadIndex = null)
        {
            if (_disposed)
            {
                return;
            }

            double clampedDuration = Clamp(durationMs, 0.0, 1000.0);
            double clampedWeak = Clamp(weakMagnitude, 0.0, 1.0);
            double clampedStrong = Clamp(strongMagnitude, 0.0, 1.0);

            if (clampedDuration <= 0.0 || (clampedWeak <= 0.0 && clampedStrong <= 0.0))
            {
                return;
            }

            int count = CopyActiveGamepads(_workingGamepads);
            if (count <= 0)
            {
                return;
            }

            int targetIndex;
            if (gamepadIndex.HasValue)
            {
                if (gamepadIndex.Value < 0 || gamepadIndex.Value >= count)
                {
                    return;
                }
                targetIndex = gamepadIndex.Value;
            }
            else
            {
                targetIndex = _lastActiveGamepadIndex >= 0 && _lastActiveGamepadIndex < count
                    ? _lastActiveGamepadIndex
                    : 0;
            }

            Gamepad targetPad = _workingGamepads[targetIndex];
            if (targetPad == null)
            {
                return;
            }

            int slotIndex = -1;
            for (int i = 0; i < MaxGamepads; i++)
            {
                if (ReferenceEquals(_rumbleTargetBySlot[i], targetPad))
                {
                    slotIndex = i;
                    break;
                }
            }

            if (slotIndex < 0)
            {
                if (_rumbleTargetBySlot[targetIndex] == null)
                {
                    slotIndex = targetIndex;
                }
                else
                {
                    for (int i = 0; i < MaxGamepads; i++)
                    {
                        if (_rumbleTargetBySlot[i] == null)
                        {
                            slotIndex = i;
                            break;
                        }
                    }

                    if (slotIndex < 0)
                    {
                        TrySetVibration(_rumbleTargetBySlot[targetIndex], default(GamepadVibration));
                        slotIndex = targetIndex;
                    }
                }
            }

            GamepadVibration vibration = new GamepadVibration
            {
                LeftMotor = clampedStrong,
                RightMotor = clampedWeak,
                LeftTrigger = 0.0,
                RightTrigger = 0.0
            };

            TrySetVibration(targetPad, vibration);
            long durationTicks = (long)Math.Round(clampedDuration * StopwatchTicksPerMillisecond);
            _rumbleTargetBySlot[slotIndex] = targetPad;
            _rumbleEndTicksBySlot[slotIndex] = Stopwatch.GetTimestamp() + durationTicks;
        }

        public void UpdateRumbleTimeout()
        {
            bool anyActive = false;
            for (int i = 0; i < MaxGamepads; i++)
            {
                if (_rumbleTargetBySlot[i] != null)
                {
                    anyActive = true;
                    break;
                }
            }

            if (!anyActive)
            {
                return;
            }

            long nowTicks = Stopwatch.GetTimestamp();
            GamepadVibration zero = default(GamepadVibration);

            for (int i = 0; i < MaxGamepads; i++)
            {
                Gamepad target = _rumbleTargetBySlot[i];
                if (target != null && nowTicks - _rumbleEndTicksBySlot[i] >= 0)
                {
                    _rumbleTargetBySlot[i] = null;
                    _rumbleEndTicksBySlot[i] = 0;
                    TrySetVibration(target, zero);
                }
            }
        }

        public void StopRumble()
        {
            GamepadVibration zero = default(GamepadVibration);

            for (int i = 0; i < MaxGamepads; i++)
            {
                Gamepad target = _rumbleTargetBySlot[i];
                if (target != null)
                {
                    _rumbleTargetBySlot[i] = null;
                    _rumbleEndTicksBySlot[i] = 0;
                    TrySetVibration(target, zero);
                }
            }
        }

        private void OnGamepadAdded(object sender, Gamepad pad)
        {
            if (pad == null)
            {
                return;
            }

            lock (_gamepadsLock)
            {
                if (!_disposed && !_connectedGamepads.Contains(pad))
                {
                    _connectedGamepads.Add(pad);
                }
            }
        }

        private void OnGamepadRemoved(object sender, Gamepad pad)
        {
            if (pad == null)
            {
                return;
            }

            lock (_gamepadsLock)
            {
                _connectedGamepads.Remove(pad);
            }
        }

        private int CopyActiveGamepads(Gamepad[] destination)
        {
            lock (_gamepadsLock)
            {
                int count = Math.Min(_connectedGamepads.Count, destination.Length);
                for (int i = 0; i < count; i++)
                {
                    destination[i] = _connectedGamepads[i];
                }

                for (int i = count; i < destination.Length; i++)
                {
                    destination[i] = null;
                }

                return count;
            }
        }

        private bool IsAnyGamepadButtonHeld(GamepadButtons button)
        {
            int count = CopyActiveGamepads(_workingGamepads);
            for (int i = 0; i < count; i++)
            {
                GamepadReading reading;
                if (TryGetReading(_workingGamepads[i], out reading) &&
                    (reading.Buttons & button) == button)
                {
                    return true;
                }
            }

            return false;
        }

        private static bool TryGetReading(Gamepad pad, out GamepadReading reading)
        {
            if (pad == null)
            {
                reading = default(GamepadReading);
                return false;
            }

            try
            {
                reading = pad.GetCurrentReading();
                return true;
            }
            catch
            {
                // Ignore controller hot-unplug races during 60 Hz polling.
                reading = default(GamepadReading);
                return false;
            }
        }

        private static void TrySetVibration(Gamepad pad, GamepadVibration vibration)
        {
            if (pad == null)
            {
                return;
            }

            try
            {
                pad.Vibration = vibration;
            }
            catch
            {
                // Ignore controller disconnect races during vibration updates.
            }
        }

        private static bool HasActiveInput(GamepadReading reading)
        {
            return reading.Buttons != GamepadButtons.None ||
                   Math.Abs(reading.LeftThumbstickX) >= 0.2 ||
                   Math.Abs(reading.LeftThumbstickY) >= 0.2 ||
                   Math.Abs(reading.RightThumbstickX) >= 0.2 ||
                   Math.Abs(reading.RightThumbstickY) >= 0.2 ||
                   reading.LeftTrigger >= TriggerThreshold ||
                   reading.RightTrigger >= TriggerThreshold;
        }

        private static QuantizedGamepadState QuantizeReading(GamepadReading reading)
        {
            // Windows.Gaming.Input uses +1 = up on thumbstick Y; W3C Gamepad API uses -1 = up.
            return new QuantizedGamepadState
            {
                Buttons = reading.Buttons,
                LeftX = QuantizeAxis(reading.LeftThumbstickX),
                LeftY = QuantizeAxis(-reading.LeftThumbstickY),
                RightX = QuantizeAxis(reading.RightThumbstickX),
                RightY = QuantizeAxis(-reading.RightThumbstickY),
                LeftTrigger = QuantizeTrigger(reading.LeftTrigger),
                RightTrigger = QuantizeTrigger(reading.RightTrigger)
            };
        }

        private static bool StatesEqual(QuantizedGamepadState a, QuantizedGamepadState b)
        {
            return a.Buttons == b.Buttons &&
                   a.LeftX == b.LeftX &&
                   a.LeftY == b.LeftY &&
                   a.RightX == b.RightX &&
                   a.RightY == b.RightY &&
                   a.LeftTrigger == b.LeftTrigger &&
                   a.RightTrigger == b.RightTrigger;
        }

        private static void AppendGamepadJson(StringBuilder sb, QuantizedGamepadState state)
        {
            GamepadButtons buttons = state.Buttons;

            sb.Append("{\"connected\":true,\"mapping\":\"standard\",\"axes\":[");
            AppendNumber(sb, state.LeftX);
            sb.Append(',');
            AppendNumber(sb, state.LeftY);
            sb.Append(',');
            AppendNumber(sb, state.RightX);
            sb.Append(',');
            AppendNumber(sb, state.RightY);
            sb.Append("],\"buttons\":[");

            AppendDigitalButton(sb, (buttons & GamepadButtons.A) != 0);
            sb.Append(',');
            AppendDigitalButton(sb, (buttons & GamepadButtons.B) != 0);
            sb.Append(',');
            AppendDigitalButton(sb, (buttons & GamepadButtons.X) != 0);
            sb.Append(',');
            AppendDigitalButton(sb, (buttons & GamepadButtons.Y) != 0);
            sb.Append(',');
            AppendDigitalButton(sb, (buttons & GamepadButtons.LeftShoulder) != 0);
            sb.Append(',');
            AppendDigitalButton(sb, (buttons & GamepadButtons.RightShoulder) != 0);
            sb.Append(',');
            AppendAnalogButton(sb, state.LeftTrigger >= TriggerThreshold, state.LeftTrigger);
            sb.Append(',');
            AppendAnalogButton(sb, state.RightTrigger >= TriggerThreshold, state.RightTrigger);
            sb.Append(',');
            AppendDigitalButton(sb, (buttons & GamepadButtons.View) != 0);
            sb.Append(',');
            AppendDigitalButton(sb, (buttons & GamepadButtons.Menu) != 0);
            sb.Append(',');
            AppendDigitalButton(sb, (buttons & GamepadButtons.LeftThumbstick) != 0);
            sb.Append(',');
            AppendDigitalButton(sb, (buttons & GamepadButtons.RightThumbstick) != 0);
            sb.Append(',');
            AppendDigitalButton(sb, (buttons & GamepadButtons.DPadUp) != 0);
            sb.Append(',');
            AppendDigitalButton(sb, (buttons & GamepadButtons.DPadDown) != 0);
            sb.Append(',');
            AppendDigitalButton(sb, (buttons & GamepadButtons.DPadLeft) != 0);
            sb.Append(',');
            AppendDigitalButton(sb, (buttons & GamepadButtons.DPadRight) != 0);

            sb.Append("]}");
        }

        private static void AppendDigitalButton(StringBuilder sb, bool pressed)
        {
            sb.Append(pressed ? "{\"pressed\":true}" : "{\"pressed\":false}");
        }

        private static void AppendAnalogButton(StringBuilder sb, bool pressed, double value)
        {
            sb.Append(pressed ? "{\"pressed\":true,\"value\":" : "{\"pressed\":false,\"value\":");
            AppendNumber(sb, value);
            sb.Append('}');
        }

        private static void AppendNumber(StringBuilder sb, double value)
        {
            if (value == 0.0)
            {
                sb.Append('0');
                return;
            }

            int scaled = (int)Math.Round(value * 1000.0);
            if (scaled == 0)
            {
                sb.Append('0');
                return;
            }

            if (scaled < 0)
            {
                sb.Append('-');
                scaled = -scaled;
            }

            int whole = scaled / 1000;
            int frac = scaled % 1000;

            if (whole < 10)
            {
                sb.Append((char)('0' + whole));
            }
            else
            {
                sb.Append(whole);
            }

            if (frac == 0)
            {
                return;
            }

            sb.Append('.');
            int d1 = frac / 100;
            int rem1 = frac % 100;
            int d2 = rem1 / 10;
            int d3 = rem1 % 10;

            sb.Append((char)('0' + d1));
            if (d2 != 0 || d3 != 0)
            {
                sb.Append((char)('0' + d2));
                if (d3 != 0)
                {
                    sb.Append((char)('0' + d3));
                }
            }
        }

        private static double QuantizeAxis(double value)
        {
            double clamped = Clamp(value, -1.0, 1.0);
            if (Math.Abs(clamped) < 0.02)
            {
                return 0.0;
            }

            return Math.Round(clamped, 3);
        }

        private static double QuantizeTrigger(double value)
        {
            double clamped = Clamp(value, 0.0, 1.0);
            if (clamped < 0.01)
            {
                return 0.0;
            }

            return Math.Round(clamped, 3);
        }

        private static double Clamp(double value, double min, double max)
        {
            if (double.IsNaN(value))
            {
                return Math.Max(min, Math.Min(max, 0.0));
            }

            if (double.IsNegativeInfinity(value))
            {
                return min;
            }

            if (double.IsPositiveInfinity(value))
            {
                return max;
            }

            if (value < min)
            {
                return min;
            }

            if (value > max)
            {
                return max;
            }

            return value;
        }
    }
}
