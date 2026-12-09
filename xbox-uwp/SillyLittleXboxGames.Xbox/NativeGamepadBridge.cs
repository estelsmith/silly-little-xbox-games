using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using Windows.Gaming.Input;

namespace SillyLittleXboxGames.Xbox
{
    /// <summary>
    /// Reads native Xbox controllers via Windows.Gaming.Input and serializes them into
    /// W3C standard Gamepad API JSON snapshots for the hosted WebView2 game engine.
    /// </summary>
    internal sealed class NativeGamepadBridge
    {
        private const int MaxGamepads = 4;
        private const double TriggerThreshold = 0.35;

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

        private readonly StringBuilder _builder = new StringBuilder(1024);
        private readonly QuantizedGamepadState[] _currentSnapshot = new QuantizedGamepadState[MaxGamepads];
        private readonly QuantizedGamepadState[] _lastSentSnapshot = new QuantizedGamepadState[MaxGamepads];
        private int _lastSentCount;
        private bool _hasLastSentSnapshot;
        private int _lastActiveGamepadIndex = -1;
        private bool _previousOverlayConfirmPressed;
        private readonly DateTime[] _rumbleEndUtcByPad = new DateTime[MaxGamepads];
        private readonly bool[] _rumbleActiveByPad = new bool[MaxGamepads];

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
            IReadOnlyList<Gamepad> gamepads = Gamepad.Gamepads;
            int count = Math.Min(gamepads.Count, MaxGamepads);
            bool changed = !_hasLastSentSnapshot || count != _lastSentCount;

            for (int i = 0; i < count; i++)
            {
                GamepadReading reading = gamepads[i].GetCurrentReading();
                if (HasActiveInput(reading))
                {
                    _lastActiveGamepadIndex = i;
                }

                QuantizedGamepadState state = QuantizeReading(reading);
                _currentSnapshot[i] = state;

                if (!changed && !StatesEqual(state, _lastSentSnapshot[i]))
                {
                    changed = true;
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
            double clampedDuration = Clamp(durationMs, 0.0, 1000.0);
            double clampedWeak = Clamp(weakMagnitude, 0.0, 1.0);
            double clampedStrong = Clamp(strongMagnitude, 0.0, 1.0);

            if (clampedDuration <= 0.0 || (clampedWeak <= 0.0 && clampedStrong <= 0.0))
            {
                return;
            }

            IReadOnlyList<Gamepad> gamepads = Gamepad.Gamepads;
            int count = Math.Min(gamepads.Count, MaxGamepads);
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

            GamepadVibration vibration = new GamepadVibration
            {
                LeftMotor = clampedStrong,
                RightMotor = clampedWeak,
                LeftTrigger = 0.0,
                RightTrigger = 0.0
            };

            TrySetVibration(gamepads[targetIndex], vibration);
            _rumbleEndUtcByPad[targetIndex] = DateTime.UtcNow.AddMilliseconds(clampedDuration);
            _rumbleActiveByPad[targetIndex] = true;
        }

        public void UpdateRumbleTimeout()
        {
            bool anyActive = false;
            for (int i = 0; i < MaxGamepads; i++)
            {
                if (_rumbleActiveByPad[i])
                {
                    anyActive = true;
                    break;
                }
            }

            if (!anyActive)
            {
                return;
            }

            DateTime now = DateTime.UtcNow;
            bool anyExpired = false;
            for (int i = 0; i < MaxGamepads; i++)
            {
                if (_rumbleActiveByPad[i] && now >= _rumbleEndUtcByPad[i])
                {
                    anyExpired = true;
                    break;
                }
            }

            if (!anyExpired)
            {
                return;
            }

            IReadOnlyList<Gamepad> gamepads = Gamepad.Gamepads;
            int count = Math.Min(gamepads.Count, MaxGamepads);
            GamepadVibration zero = new GamepadVibration
            {
                LeftMotor = 0.0,
                RightMotor = 0.0,
                LeftTrigger = 0.0,
                RightTrigger = 0.0
            };

            for (int i = 0; i < MaxGamepads; i++)
            {
                if (_rumbleActiveByPad[i] && now >= _rumbleEndUtcByPad[i])
                {
                    _rumbleActiveByPad[i] = false;
                    _rumbleEndUtcByPad[i] = DateTime.MinValue;
                    if (i < count)
                    {
                        TrySetVibration(gamepads[i], zero);
                    }
                }
            }
        }

        public void StopRumble()
        {
            bool anyActive = false;
            for (int i = 0; i < MaxGamepads; i++)
            {
                if (_rumbleActiveByPad[i])
                {
                    anyActive = true;
                }
                _rumbleActiveByPad[i] = false;
                _rumbleEndUtcByPad[i] = DateTime.MinValue;
            }

            if (!anyActive)
            {
                return;
            }

            IReadOnlyList<Gamepad> gamepads = Gamepad.Gamepads;
            int count = Math.Min(gamepads.Count, MaxGamepads);
            if (count <= 0)
            {
                return;
            }

            GamepadVibration zero = new GamepadVibration
            {
                LeftMotor = 0.0,
                RightMotor = 0.0,
                LeftTrigger = 0.0,
                RightTrigger = 0.0
            };

            for (int i = 0; i < count; i++)
            {
                TrySetVibration(gamepads[i], zero);
            }
        }

        private static bool IsAnyGamepadButtonHeld(GamepadButtons button)
        {
            IReadOnlyList<Gamepad> gamepads = Gamepad.Gamepads;
            int count = Math.Min(gamepads.Count, MaxGamepads);
            for (int i = 0; i < count; i++)
            {
                GamepadReading reading = gamepads[i].GetCurrentReading();
                if ((reading.Buttons & button) == button)
                {
                    return true;
                }
            }

            return false;
        }

        private static void TrySetVibration(Gamepad pad, GamepadVibration vibration)
        {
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
            sb.Append(value.ToString("0.###", CultureInfo.InvariantCulture));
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
            if (double.IsNaN(value) || double.IsInfinity(value))
            {
                return min;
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
