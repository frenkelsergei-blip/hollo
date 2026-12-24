# Third-party notices

Hollo's own code is under the [MIT license](LICENSE), and its characters are under
[their own license](LICENSE-CHARACTERS.md). Some parts it uses are under other licenses.

## Local voice and "Hey Hollo"

The local English voice (Kokoro), the offline wake word and, on Windows and Intel Macs, speech
recognition run on
[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) through the `sherpa-onnx-node` package
(Apache-2.0), with [ONNX Runtime](https://github.com/microsoft/onnxruntime) (MIT).

The native library in that package includes
[eSpeak NG](https://github.com/espeak-ng/espeak-ng), which is under the
**GNU General Public License v3.0 or later**. eSpeak NG turns words that are not in Kokoro's
dictionary into sounds. Its source code is at https://github.com/espeak-ng/espeak-ng.

What this means:

- Hollo's source code stays MIT (its characters have their own license). Using it, changing it and
  sharing it is unaffected.
- A built copy of the app (an installer or `.app`) contains eSpeak NG, so when you share a
  built copy, that part comes with the GPL's terms: pass on this notice and where to get the
  eSpeak NG source.

The models are downloaded on first use and are not part of this repository:

- Kokoro v1.0 (Apache-2.0), with its eSpeak NG data (GPL-3.0-or-later)
- The wake-word model from sherpa-onnx's releases (Apache-2.0)
- OpenAI's Whisper large-v3-turbo (MIT), converted for sherpa-onnx

## Holidays and the calendar

Holiday dates are worked out on your computer:

- [astronomy-engine](https://github.com/cosinekitty/astronomy) (MIT) finds new moons, the sun's
  position, sunrise and sunset (Lunar New Year, Hindu, Sikh and Buddhist days, Nowruz).
- The Hebrew, Islamic (Umm al-Qura) and Persian calendars come from the system's own
  internationalization data (ICU, Unicode license) through JavaScript's `Intl`.
- The Jewish dates are checked in tests against dates from [Hebcal](https://www.hebcal.com)
  (CC BY 4.0), kept in `scripts/fixtures-jewish-holidays.json`. Hebcal's code is not part of Hollo.

The holiday icons are original drawings made for Hollo.

## Fonts

Fraunces, Inter and the other bundled fonts are under the SIL Open Font License 1.1.
