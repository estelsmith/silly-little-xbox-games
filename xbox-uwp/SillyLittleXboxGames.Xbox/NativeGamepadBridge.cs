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

        private readonly StringBuilder _builder = new StringBuilder(1024);
        private string _lastSentJson;
        private int _lastActiveGamepadIndex = -1;
        private bool _previousOverlayConfirmPressed;
        private readonly DateTime[] _rumbleEndUtcByPad = new DateTime[MaxGamepads];
        private readonly bool[] _rumbleActiveByPad = new bool[MaxGamepads];

        public void ResetLastSent()
        {
            _lastSentJson = null;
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

            _builder.Clear();
            _builder.Append("{\"type\":\"gamepad-state\",\"gamepads\":[");

            for (int i = 0; i < count; i++)
            {
                if (i > 0)
                {
                    _builder.Append(',');
                }

                GamepadReading reading = gamepads[i].GetCurrentReading();
                if (HasActiveInput(reading))
                {
                    _lastActiveGamepadIndex = i;
                }

                AppendGamepadJson(_builder, reading);
            }

            _builder.Append("]}");

            string json = _builder.ToString();
            if (string.Equals(json, _lastSentJson, StringComparison.Ordinal))
            {
                return null;
            }

            _lastSentJson = json;
            return json;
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
            DateTime now = DateTime.UtcNow;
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

            ApplyVibration(new GamepadVibration
            {
                LeftMotor = 0.0,
                RightMotor = 0.0,
                LeftTrigger = 0.0,
                RightTrigger = 0.0
            });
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

        private void ApplyVibration(GamepadVibration vibration)
        {
            IReadOnlyList<Gamepad> gamepads = Gamepad.Gamepads;
            int count = Math.Min(gamepads.Count, MaxGamepads);
            if (count <= 0)
            {
                return;
            }

            bool isZero =
                vibration.LeftMotor <= 0.0 &&
                vibration.RightMotor <= 0.0 &&
                vibration.LeftTrigger <= 0.0 &&
                vibration.RightTrigger <= 0.0;

            if (isZero)
            {
                for (int i = 0; i < count; i++)
                {
                    TrySetVibration(gamepads[i], vibration);
                }

                return;
            }

            int targetIndex = _lastActiveGamepadIndex >= 0 && _lastActiveGamepadIndex < count
                ? _lastActiveGamepadIndex
                : 0;
            TrySetVibration(gamepads[targetIndex], vibration);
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

        private static void AppendGamepadJson(StringBuilder sb, GamepadReading reading)
        {
            GamepadButtons buttons = reading.Buttons;

            // Windows.Gaming.Input uses +1 = up on thumbstick Y; W3C Gamepad API uses -1 = up.
            double leftX = QuantizeAxis(reading.LeftThumbstickX);
            double leftY = QuantizeAxis(-reading.LeftThumbstickY);
            double rightX = QuantizeAxis(reading.RightThumbstickX);
            double rightY = QuantizeAxis(-reading.RightThumbstickY);
            double leftTrigger = QuantizeTrigger(reading.LeftTrigger);
            double rightTrigger = QuantizeTrigger(reading.RightTrigger);

            sb.Append("{\"connected\":true,\"mapping\":\"standard\",\"axes\":[");
            AppendNumber(sb, leftX);
            sb.Append(',');
            AppendNumber(sb, leftY);
            sb.Append(',');
            AppendNumber(sb, rightX);
            sb.Append(',');
            AppendNumber(sb, rightY);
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
            AppendAnalogButton(sb, leftTrigger >= TriggerThreshold, leftTrigger);
            sb.Append(',');
            AppendAnalogButton(sb, rightTrigger >= TriggerThreshold, rightTrigger);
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
