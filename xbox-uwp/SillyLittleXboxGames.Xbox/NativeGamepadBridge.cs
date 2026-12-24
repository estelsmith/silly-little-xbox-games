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
            public bool Connected;
            public GamepadButtons Buttons;
            public double LeftX;
            public double LeftY;
            public double RightX;
            public double RightY;
            public double LeftTrigger;
            public double RightTrigger;
        }

        private readonly object _gamepadsLock = new object();
        private readonly Gamepad[] _slots = new Gamepad[MaxGamepads];
        private readonly Gamepad[] _workingGamepads = new Gamepad[MaxGamepads];
        private readonly StringBuilder _builder = new StringBuilder(256);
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
                    AssignSlotLocked(initial[i]);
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
                for (int i = 0; i < _slots.Length; i++)
                {
                    _slots[i] = null;
                }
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

        public string BuildNeutralStateJson()
        {
            CopyGamepadSlots(_workingGamepads);
            int highestConnectedSlot = -1;
            for (int i = 0; i < MaxGamepads; i++)
            {
                if (_workingGamepads[i] != null)
                {
                    highestConnectedSlot = i;
                }
            }

            int count = highestConnectedSlot + 1;
            _builder.Clear();
            _builder.Append("{\"type\":\"gamepad-state\",\"gamepads\":[");
            for (int i = 0; i < count; i++)
            {
                if (i > 0)
                {
                    _builder.Append(',');
                }

                if (_workingGamepads[i] == null)
                {
                    _builder.Append("null");
                }
                else
                {
                    _builder.Append("[0,0,0,0,0,0,0]");
                }
            }

            _builder.Append("]}");
            ResetLastSent();
            return _builder.ToString();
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
            CopyGamepadSlots(_workingGamepads);
            int highestConnectedSlot = -1;

            for (int i = 0; i < MaxGamepads; i++)
            {
                Gamepad pad = _workingGamepads[i];
                GamepadReading reading;
                if (pad == null || !TryGetReading(pad, out reading))
                {
                    _currentSnapshot[i] = default(QuantizedGamepadState);
                    continue;
                }

                if (HasActiveInput(reading))
                {
                    _lastActiveGamepadIndex = i;
                }

                _currentSnapshot[i] = QuantizeReading(reading);
                highestConnectedSlot = i;
            }

            int count = highestConnectedSlot + 1;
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
                if (!state.Connected)
                {
                    _builder.Append("null");
                }
                else
                {
                    AppendCompactGamepadJson(_builder, state);
                }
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

            CopyGamepadSlots(_workingGamepads);

            int targetIndex = -1;
            if (gamepadIndex.HasValue)
            {
                if (gamepadIndex.Value < 0 || gamepadIndex.Value >= MaxGamepads)
                {
                    return;
                }
                targetIndex = gamepadIndex.Value;
            }
            else if (_lastActiveGamepadIndex >= 0 &&
                     _lastActiveGamepadIndex < MaxGamepads &&
                     _workingGamepads[_lastActiveGamepadIndex] != null)
            {
                targetIndex = _lastActiveGamepadIndex;
            }
            else
            {
                for (int i = 0; i < MaxGamepads; i++)
                {
                    if (_workingGamepads[i] != null)
                    {
                        targetIndex = i;
                        break;
                    }
                }
            }

            if (targetIndex < 0)
            {
                return;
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

        private void AssignSlotLocked(Gamepad pad)
        {
            if (pad == null || _disposed)
            {
                return;
            }

            for (int i = 0; i < MaxGamepads; i++)
            {
                if (ReferenceEquals(_slots[i], pad))
                {
                    return;
                }
            }

            for (int i = 0; i < MaxGamepads; i++)
            {
                if (_slots[i] == null)
                {
                    _slots[i] = pad;
                    return;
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
                AssignSlotLocked(pad);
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
                for (int i = 0; i < MaxGamepads; i++)
                {
                    if (ReferenceEquals(_slots[i], pad))
                    {
                        _slots[i] = null;
                        if (_lastActiveGamepadIndex == i)
                        {
                            _lastActiveGamepadIndex = -1;
                        }
                        break;
                    }
                }
            }
        }

        private void CopyGamepadSlots(Gamepad[] destination)
        {
            lock (_gamepadsLock)
            {
                int count = Math.Min(_slots.Length, destination.Length);
                for (int i = 0; i < count; i++)
                {
                    destination[i] = _slots[i];
                }

                for (int i = count; i < destination.Length; i++)
                {
                    destination[i] = null;
                }
            }
        }

        private bool IsAnyGamepadButtonHeld(GamepadButtons button)
        {
            CopyGamepadSlots(_workingGamepads);
            for (int i = 0; i < MaxGamepads; i++)
            {
                GamepadReading reading;
                if (_workingGamepads[i] != null &&
                    TryGetReading(_workingGamepads[i], out reading) &&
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
                Connected = true,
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
            return a.Connected == b.Connected &&
                   a.Buttons == b.Buttons &&
                   a.LeftX == b.LeftX &&
                   a.LeftY == b.LeftY &&
                   a.RightX == b.RightX &&
                   a.RightY == b.RightY &&
                   a.LeftTrigger == b.LeftTrigger &&
                   a.RightTrigger == b.RightTrigger;
        }

        private static int BuildButtonMask(QuantizedGamepadState state)
        {
            GamepadButtons buttons = state.Buttons;
            int mask = 0;
            if ((buttons & GamepadButtons.A) != 0) mask |= 1 << 0;
            if ((buttons & GamepadButtons.B) != 0) mask |= 1 << 1;
            if ((buttons & GamepadButtons.X) != 0) mask |= 1 << 2;
            if ((buttons & GamepadButtons.Y) != 0) mask |= 1 << 3;
            if ((buttons & GamepadButtons.LeftShoulder) != 0) mask |= 1 << 4;
            if ((buttons & GamepadButtons.RightShoulder) != 0) mask |= 1 << 5;
            if (state.LeftTrigger >= TriggerThreshold) mask |= 1 << 6;
            if (state.RightTrigger >= TriggerThreshold) mask |= 1 << 7;
            if ((buttons & GamepadButtons.View) != 0) mask |= 1 << 8;
            if ((buttons & GamepadButtons.Menu) != 0) mask |= 1 << 9;
            if ((buttons & GamepadButtons.LeftThumbstick) != 0) mask |= 1 << 10;
            if ((buttons & GamepadButtons.RightThumbstick) != 0) mask |= 1 << 11;
            if ((buttons & GamepadButtons.DPadUp) != 0) mask |= 1 << 12;
            if ((buttons & GamepadButtons.DPadDown) != 0) mask |= 1 << 13;
            if ((buttons & GamepadButtons.DPadLeft) != 0) mask |= 1 << 14;
            if ((buttons & GamepadButtons.DPadRight) != 0) mask |= 1 << 15;
            return mask;
        }

        private static void AppendCompactGamepadJson(StringBuilder sb, QuantizedGamepadState state)
        {
            sb.Append('[');
            sb.Append(BuildButtonMask(state));
            sb.Append(',');
            AppendNumber(sb, state.LeftX);
            sb.Append(',');
            AppendNumber(sb, state.LeftY);
            sb.Append(',');
            AppendNumber(sb, state.RightX);
            sb.Append(',');
            AppendNumber(sb, state.RightY);
            sb.Append(',');
            AppendNumber(sb, state.LeftTrigger);
            sb.Append(',');
            AppendNumber(sb, state.RightTrigger);
            sb.Append(']');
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
            if (Math.Abs(clamped) < 0.12)
            {
                return 0.0;
            }

            return Math.Round(clamped, 2);
        }

        private static double QuantizeTrigger(double value)
        {
            double clamped = Clamp(value, 0.0, 1.0);
            if (clamped < 0.02)
            {
                return 0.0;
            }

            return Math.Round(clamped, 2);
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
