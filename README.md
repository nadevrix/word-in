<p align="center"><img src="public/logo.png" width="150" alt="Word In logo: a lighthouse keeper raising his hand to save your turn"></p>

# Word In

**A voice for Deaf people in group calls.** You sign, and the whole call hears you. They talk, and you read who said what. It works on top of the call app you already use, and your friends install nothing.

[Try it](https://word-in.pages.dev) · [Watch the video](https://www.youtube.com/watch?v=iZkKu6HmdTg) · Made for the IRIS 5 Hackathon with the [Sign-Speak API](https://docs.sign-speak.com)

![The call hears Ana](docs/call.jpg)

## The problem

In a loud group call, whoever makes noise gets the floor. The app shows the person who is talking. A Deaf person who signs makes no noise, so the call never turns to them. By the time they type in the chat, the topic is gone.

Live captions help Deaf people follow. They do not help them cut in.

## What it does

| | |
|---|---|
| **Saves your turn first** | Reading a signed sentence takes a few seconds, and that is enough to lose your turn. So the moment your hands go up, the call hears "Ana is signing". |
| **Speaks phrase by phrase** | IRIS 5 reads while you sign. Only the words that will not change any more are spoken. |
| **Follows your hands** | Small signing speaks softly. Big, fast signing speaks up. |
| **Writes what the others say** | One colour per voice. What was said while you were signing is marked as new, because nobody can sign and read at the same time. |
| **Lets you check first** | If you want, nothing is spoken until you have read it and fixed it. You can also type. |
| **Shows an avatar if you prefer** | Pick the Word In camera and the call sees an avatar, labelled as one, with your words under it. |

## Two ways to use it

Both use the same engine and the same panel. You need an access code, because reading signs costs money per minute.

### In your browser

1. Download [word-in-chrome.zip](https://word-in.pages.dev/word-in-chrome.zip) and unzip it.
2. Open `chrome://extensions`, turn on **Developer mode**, press **Load unpacked** and choose the folder.
3. Open your call. The Word In panel shows up. Write your name and your access code, and read and tick the agreement.
4. In the call, choose **Word In** as the microphone, and turn the switch on.

Each tab has its own voice, its own text and its own history.

### On your computer

```
cd desktop
npm install
npm start
```

On Linux it creates the **Word-In** microphone by itself and removes it when it closes. Windows needs [VB-CABLE](https://vb-audio.com/Cable/) and macOS needs [BlackHole](https://github.com/ExistentialAudio/BlackHole). Only Linux has been tried so far.

## How it works

```mermaid
flowchart LR
  H[Your camera] -->|WebRTC| I[IRIS 5]
  I -->|signing started| T[Turn: saves the floor]
  I -->|final phrases| T
  T --> V[Sign-Speak voice] --> M[Word In microphone] --> C[Any call app]
  C -->|everybody else| A[Sign-Speak speech to text] --> P[Panel: who said what]
```

- **No call service has to cooperate.** The extension adds one microphone and one camera to the list that the page sees (`src/extension/gate.js`). The app believes it is using a normal microphone. That is why it also works on call apps we do not know.
- **Reading starts in the past.** By the time signing is noticed, the first sign is already over. So we ask IRIS 5 to start one second earlier (`slr.start` with `preroll_frames`). In our tests this recovered a "Yes" that used to get lost.
- **The picture starts sharp.** Browsers begin a call with a blurry picture and improve it over several seconds. Hands cannot wait, so we ask for a clear picture from the first second (`src/engine/signer.js`).
- **The turn is a small machine with tests.** It gives the floor back only when hands are down, the text has arrived and everything was said (`src/engine/turn.js`).
- **The key never leaves the server.** The browser gets a secret that opens one session (`functions/api/session.js`).

### Which parts of the Sign-Speak API

| For | We use |
|---|---|
| Reading signs live | Real-time session over WebRTC, `iris.5.glance`, continuous recognition, sign activity detection |
| Reading what the others say | `asr.1`, in the same session |
| Your voice | `POST /audio/speech` |
| Ana, in the demo | The signing avatar, `slg.3.md` |

## What we checked

- **A real call on [Jitsi Meet](https://jitsi.org)**, on a public server, between two browsers. Ana's had the extension, and Leo's had nothing installed. Jitsi listed the Word In microphone by itself. We recorded what reached Leo's browser: "Ana is signing", and then her sentence. Her panel wrote down what Leo said.
- **A bare call page with strict security rules**, where the panel told two voices apart.
- **The desktop app on Linux**, recording what came out of its microphone.
- `npm test` for the rules of the turn.

We did not have a Deaf signer with us during the hackathon. The signer in our tests and in the demo is Sign-Speak's avatar. Trying it with Deaf people is the next step, and the most important one.

## What it cannot do

- It reads American Sign Language and speaks English.
- It misreads sometimes. Short, clear sentences work best. It is not for medical, legal or emergency calls.
- It is for the calls where there is no interpreter. It does not replace one.
- In calls where the service mixes every voice into one, everybody shows up as the same voice.
- Readings vary, and some are wrong. In our tests, "I ordered two pizzas" has also come out as "I went to VRS". If a mistake would matter, turn on the option to check your words before they are spoken.
- We have only tried it on Jitsi Meet. Google Meet, Zoom, Teams and Discord are still to be tried.

## Run it

```
npm install
cp .dev.vars.example .dev.vars   # your Sign-Speak key and an access code
npm run dev                      # the site, on http://localhost:5195
npm run pack                     # the extension and the desktop panel
npm test
```

## What is new and what is not

Everything in this repository was made during the hackathon, except what [CREDITS.md](CREDITS.md) lists: the 3D friends and their movements, the rooms, the fonts and the libraries. The code that animates the friends started from one of our earlier projects.

MIT license.
