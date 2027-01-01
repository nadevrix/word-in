import { Call } from './call.js'
const $ = (s) => document.querySelector(s), call = (window.call = new Call()), say = (t) => ($('#err').textContent = t || '')
let flip
const play = async () => { $('#cover').hidden = true; $('#again').hidden = true; await call.story(() => new Promise((ok) => (flip = ok))) }
$('#start').onclick = () => { $('#start').textContent = 'Joining'; call.load().then(play, (e) => { $('#start').textContent = 'Try again'; console.error(e) }) }
$('#switch').onclick = () => { const on = !call.on; call.setOn(on); if (on && flip) { flip(); flip = null } }
$('#check').onchange = (e) => { if (call.turn) call.turn.check = e.target.checked; call.check = e.target.checked }
$('#again').onclick = () => location.reload(); call.onEnd = () => ($('#again').hidden = false); call.onTrouble = say

const given = new URLSearchParams(location.search).get('code'); if (given) $('#code').value = given
const sit = async (mine) => {
  say(); call.code = $('#code').value.trim(); if (!call.code) return say('Write the access code from the hackathon entry.')
  if (mine && !$('#agree').checked) return say('Please tick the box first: your camera picture goes to Sign-Speak to be read.')
  call.stop(); flip = null; let stream
  try {
    if (mine) stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, frameRate: 30 } })
    $('#cover').hidden = true; $('#stage').scrollIntoView({ block: 'center' }); await call.live(stream); call.turn.check = $('#check').checked
    if (mine) { call.caption('ana', 'Sign something. The call will hear you.', true); call.chatter() } else { await new Promise((r) => setTimeout(r, 1500)); await call.second(); call.signer?.close() }
  } catch (e) { stream?.getTracks().forEach((t) => t.stop()); call.setOn(false); say(e.name === 'NotAllowedError' ? 'The camera is blocked. Allow it in the address bar and try again.' : e.message) }
}
$('#enter').onsubmit = (e) => { e.preventDefault(); sit(true) }; $('#analive').onclick = () => sit(false); addEventListener('pagehide', () => call.signer?.close())
new IntersectionObserver((e, o) => { if (e[0].isIntersecting) { o.disconnect(); call.load().catch((x) => console.error(x)) } }, { rootMargin: '200px' }).observe($('#call'))
