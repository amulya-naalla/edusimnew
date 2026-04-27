/**
 * events.js — Session orchestrator
 * Drives the full session sequence and injects dynamic side events.
 */

import * as THREE from 'three';
import { state, resetSession, pushMessage, addNote } from './state.js';
import { buildSystemPrompt, getPeerBubble, SUBJECTS } from './topics.js';
import { streamTeacherTurn, getPeerAnswer, getFallbackDialogue, generatePeerDoubt } from './api.js';
import {
  setPhase, showDialogue, appendDialogueChunk, finaliseDialogue,
  hideDialogue, showThoughtBubble, updateThoughtBubble, promptPlayerAnswer,
  openNotes, openBoardZoom, showEndScreen, dismissAllBubbles,
} from './dialogue.js';
import { setPeerState, setTeacherState } from './characters.js';
import { setBlackboardImage } from './room.js';
import { lockMovement, unlockMovement } from './controls.js';

// These are injected by main.js after the 3D scene is built
let teacherRef = null;
let peersRef   = [];
let cameraRef  = null;
let rendererRef = null;

export function injectSceneRefs(teacher, peers, camera, renderer) {
  teacherRef  = teacher;
  peersRef    = peers;
  cameraRef   = camera;
  rendererRef = renderer;
}

// ─── Session entry point ──────────────────────────────────────────────────

export async function startSession(subject, conceptKey) {
  resetSession();

  state.subject      = subject;
  state.conceptKey   = conceptKey;
  state.conceptLabel = SUBJECTS[subject].concepts[conceptKey].label;
  state.isActive     = true;

  // Lock movement — player must sit during the session
  lockMovement();

  // Initialise peer states from their defaults
  peersRef.forEach(p => {
    state.peerStates[p.name] = p.state;
  });

  // NOTE: doubt loop is started later, at lecture phase
  await delay(600);

  // ── 1. INTRO ──────────────────────────────────────────────
  setPhase('intro');
  setTeacherState(teacherRef, 'TALKING');

  const systemPrompt = buildSystemPrompt(subject, conceptKey);
  const concept = SUBJECTS[subject].concepts[conceptKey];
  const introPrompt = `[PHASE: INTRO] Begin the class on "${state.conceptLabel}". In 2-3 spoken sentences: greet the class, name the topic exactly as "${state.conceptLabel}", and explain in one sentence why it matters or where it appears in the real world. Start immediately — no "today we will" preamble.`;

  pushMessage('user', introPrompt);
  await teacherSpeak(
    systemPrompt,
    `Good ${getTimeOfDay()}, everyone. Today we're covering ${state.conceptLabel} — one of the most important ideas in this course. Let's get started.`
  );

  await delay(1200);

  // ── 2. LECTURE PHASE (2–3 exchanges) ─────────────────────
  setPhase('lecture');
  startDoubtLoop(); // students start forming doubts once lecture begins

  // Show image on board dynamically based on the specific teaching concept
  const conceptName = encodeURIComponent(state.conceptLabel + " educational presentation slide diagram white background clean line art");
  const boardImage = SUBJECTS[subject].concepts[conceptKey].image || 
                     `https://image.pollinations.ai/prompt/${conceptName}?width=950&height=534&nologo=true`;
  setBlackboardImage(boardImage);

  setTeacherState(teacherRef, 'WRITING');

  for (let i = 0; i < 3; i++) {
    await delay(800);
    await maybeFireSideEvent('lecture');

    const keyPoints = concept.keyPoints || [];
    let lecturePrompt = '';
    let lectureFallback = '';

    if (i === 0) {
      lecturePrompt = `[PHASE: LECTURE 1] Teach the first key point of "${state.conceptLabel}". State the rule or fact clearly, then give one concrete real-world example. End by asking Priya or Raj a direct, challenging question about it. Do NOT ask the Player. Do NOT use filler.`;
      lectureFallback = `Let's begin with the foundations of ${state.conceptLabel}. ${
        keyPoints[0] || 'The first key principle defines the entire framework.'
      } Priya — can you tell me what this implies in a real-world scenario?`;
    } else if (i === 1) {
      lecturePrompt = `[PHASE: LECTURE 2] Teach the next key concept of "${state.conceptLabel}" — introduce new information, do not repeat the previous turn. Give a brief example or equation. End by asking Arjun, Lena, or Sofia a mid-level question about the new material. Do NOT ask the Player.`;
      lectureFallback = `Building on that, let's cover the next core idea. ${
        keyPoints[1] || 'This concept extends what we just covered.'
      } Arjun — how would you apply this to a new problem?`;
    } else {
      lecturePrompt = `[PHASE: LECTURE 3] Cover the final advanced aspect of "${state.conceptLabel}". Provide a counter-intuitive fact or an edge case. End by asking Kai or Zoe a basic question to test their attention. Do NOT ask the Player.`;
      lectureFallback = `Finally, we must consider the edge cases. ${
        keyPoints[2] || 'Sometimes the standard rules break down under extreme conditions.'
      } Zoe — are you following this? What's the main takeaway so far?`;
    }

    pushMessage('user', lecturePrompt);
    // Alternate between writing and pointing during lectures to show dynamism
    setTeacherState(teacherRef, i % 2 === 0 ? 'WRITING' : 'POINTING');
    await teacherSpeak(systemPrompt, lectureFallback);

    await delay(600);

    // Extract targeted student from teacher's dialogue
    const lastTeacherMsg = state.messages[state.messages.length - 1].content;
    const allNames = peersRef.map(p => p.name);
    const mentionedNames = allNames.filter(n => lastTeacherMsg.includes(n));
    const defaultName = i === 0 ? 'Priya' : 'Arjun';
    const peerName = mentionedNames.length > 0 ? mentionedNames[0] : defaultName;
    
    // Simulate peer answering
    const peer = peersRef.find(p => p.name === peerName);
    let lastPeerAns = '';
    if (peer) {
      setPeerState(peer, 'ANSWERING');
      const peerQ   = SUBJECTS[subject].concepts[conceptKey].sampleQuestion;
      const pdfCtx  = SUBJECTS[subject].concepts[conceptKey].pdfContext;
      lastPeerAns   = await getPeerAnswer(peerName, peer.level, state.conceptLabel, peerQ, pdfCtx);
      await showDialogue(peerName, lastPeerAns); // non-streaming static display
      setPeerState(peer, 'ENGAGED');
    }

    // Teacher feedback — reuse the already-fetched peer answer
    pushMessage('user', `${peerName} just answered: "${lastPeerAns || 'something reasonable'}". Give a brief 1-2 sentence feedback on their answer.`);
    const kpAll = concept.keyPoints || [];
    await teacherSpeak(
      systemPrompt,
      `Good effort, ${peerName}. The key thing to remember is: ${
        kpAll[i] || state.conceptLabel + ' requires precise understanding of each component.'
      } Let's continue.`
    );
    await delay(600);
  }

  // ── 3. Q&A PHASE ──────────────────────────────────────────
  setPhase('qa');
  setTeacherState(teacherRef, 'POINTING');
  await delay(600);
  await maybeFireSideEvent('qa');

  // Struggling student gives wrong answer
  const struggler = peersRef.find(p => p.level === 'struggling' && p.state !== 'SLEEPING');
  if (struggler) {
    const q = SUBJECTS[subject].concepts[conceptKey].sampleQuestion;
    const pdfCtx = SUBJECTS[subject].concepts[conceptKey].pdfContext;
    pushMessage('user', `[PHASE: Q&A] Ask ${struggler.name} this exact question: "${q}" — address them by name. Keep the question direct and specific to "${state.conceptLabel}". Do not add preamble.`);
    await teacherSpeak(
      systemPrompt,
      `${struggler.name}, let me put this directly to you: ${q}`
    );
    await delay(800);

    setPeerState(struggler, 'ANSWERING');
    const wrongAns = await getPeerAnswer(struggler.name, 'struggling', state.conceptLabel, q, pdfCtx);
    await showDialogue(struggler.name, wrongAns);
    pushMessage('assistant', wrongAns);
    setPeerState(struggler, 'DISTRACTED');

    const corrKp = concept.keyPoints || [];
    pushMessage('user', `[PHASE: Q&A CORRECTION] ${struggler.name} just said: "${wrongAns}". Correct them in exactly 2 sentences: first name the specific misconception, then state the correct fact about "${state.conceptLabel}". Be encouraging but precise.`);
    await teacherSpeak(
      systemPrompt,
      `Not quite — there's an important distinction here. ${
        corrKp[1] || 'The correct understanding of ' + state.conceptLabel + ' requires starting from first principles.'
      } Don't worry, let's work through it together.`
    );
    await delay(600);
  }

  // ── 4. COLD CALL ──────────────────────────────────────────
  setPhase('coldcall');
  setTeacherState(teacherRef, 'POINTING');
  await delay(1000);

  pushMessage('user', `[PHASE: COLD CALL] Address the [Player] directly. Say exactly "Alright, let\'s hear from you." then invent a brand new, challenging, thought-provoking question about "${state.conceptLabel}" that hasn't been asked yet today. Do not answer it yourself.`);

  // Stream teacher cold-call
  let coldCallText = '';
  await new Promise(resolve => {
    showDialogue('Professor Chen', '', true);
    streamTeacherTurn(
      state.messages,
      systemPrompt,
      chunk => { appendDialogueChunk(chunk); coldCallText += chunk; },
      full  => { pushMessage('assistant', full); finaliseDialogue('Professor Chen', full).then(() => resolve()); },
      ()    => {
        const fbQ = concept.sampleQuestion || 'Can you summarize how this all fits together?';
        coldCallText = "Alright, let's hear from you. " + fbQ;
        showDialogue('Professor Chen', coldCallText).then(() => resolve());
      }
    );
  });

  // Since it's dynamic, extract the last sentence as the question for notes
  const matchQ = coldCallText.match(/([^.?!]+[?])/g);
  const guessedQ = matchQ ? matchQ[matchQ.length - 1].trim() : 'Cold Call Question';
  addNote('Professor asked', guessedQ);
  await delay(1200);

  // ── 5. PLAYER ANSWERS ────────────────────────────────────
  const playerAnswer = await promptPlayerAnswer("Your answer:");
  state.playerAnswer = playerAnswer;
  addNote("Your Answer", playerAnswer);

  await delay(400);

  // ── 6. TEACHER EVALUATES ──────────────────────────────────
  setPhase('eval');
  setTeacherState(teacherRef, 'TALKING');

  pushMessage('user', playerAnswer);
  pushMessage('user', `[PHASE: EVALUATION] The student just answered: "${playerAnswer}". Provide a detailed, 4-6 sentence educational evaluation: 1. State if they are right or wrong. 2. Thoroughly explain *why* using a concrete technical fact or formula about "${state.conceptLabel}". 3. Point out one missing nuance. 4. Finally, end with SCORE: X/5.`);
  const evalKp = concept.keyPoints || [];
  await teacherSpeak(
    systemPrompt,
    `Your answer gives us a good starting point. The core underlying mechanism of ${state.conceptLabel} requires strict adherence to its rules. For instance, ${
      evalKp[0] || 'we cannot ignore the foundational constraints.'
    } You missed some of the deeper technical nuance, but the intuition is there. SCORE: 3/5.`
  );

  // Parse score from teacher's evaluation
  const evalText = state.messages[state.messages.length - 1]?.content || '';
  const scoreMatch = evalText.match(/SCORE:\s*([1-5])/i);
  state.playerScore = scoreMatch ? parseInt(scoreMatch[1]) : 3;
  state.teacherEvaluation = evalText;
  addNote('Teacher Evaluation', evalText.slice(0, 280));

  await delay(1800);

  // ── 7. CLOSING ────────────────────────────────────────────
  setPhase('closing');
  setTeacherState(teacherRef, 'TALKING');
  await delay(600);

  pushMessage('user', `[PHASE: CLOSING] Close today's session on "${state.conceptLabel}". In 3-4 sentences summarise exactly which concepts and facts were covered today — name them specifically, do not speak in generalities. End with: KEY TAKEAWAY: followed by one memorable sentence that captures the single most important idea from "${state.conceptLabel}".`);
  const closingKp = concept.keyPoints || [];
  await teacherSpeak(
    systemPrompt,
    `Today we covered ${state.conceptLabel} in depth. ${
      closingKp.slice(0, 3).join(' We also established that ')
    } KEY TAKEAWAY: ${
      closingKp[0] || 'Mastering the fundamentals of ' + state.conceptLabel + ' is essential to progress in this subject.'
    }`
  );

  // Parse key takeaway
  const closingText = state.messages[state.messages.length - 1]?.content || '';
  const takeawayMatch = closingText.match(/KEY TAKEAWAY:\s*(.+)/i);
  state.keyTakeaway = takeawayMatch ? takeawayMatch[1].trim() : `Understanding ${state.conceptLabel} is foundational to mastering the subject.`;
  addNote('Key Takeaway', state.keyTakeaway);

  await delay(2000);

  // ── 8. SESSION END ────────────────────────────────────────
  setPhase('done');
  state.isActive = false;
  stopDoubtLoop();
  setTeacherState(teacherRef, 'IDLE');
  setBlackboardImage(null);
  unlockMovement(); // Player can explore freely after class

  // Auto-open notes
  openNotes();

  await delay(1500);

  showEndScreen({
    concept:      state.conceptLabel,
    score:        state.playerScore,
    playerAnswer: state.playerAnswer,
    takeaway:     state.keyTakeaway,
  });
}

// ─── Teacher speak helper ─────────────────────────────────────────────────

/**
 * Stream a teacher turn and wait for completion.
 * @param {string} systemPrompt
 * @param {string|null} fallback — text to show if API fails
 * @param {boolean} saveToHistory — save assistant reply to state.messages
 */
async function teacherSpeak(systemPrompt, fallback = null, saveToHistory = true) {
  return new Promise(resolve => {
    let accumulated = '';

    showDialogue('Professor Chen', '', true);

    streamTeacherTurn(
      state.messages,
      systemPrompt,
      chunk => {
        appendDialogueChunk(chunk);
        accumulated += chunk;
      },
      full => {
        finaliseDialogue('Professor Chen', full).then(() => {
          if (saveToHistory || true) pushMessage('assistant', full);
          resolve();
        });
      },
      () => {
        // Fallback
        const fb = fallback || getFallbackDialogue();
        showDialogue('Professor Chen', fb).then(() => {
          pushMessage('assistant', fb);
          resolve();
        });
      }
    );
  });
}

// ─── Side events ──────────────────────────────────────────────────────────

async function maybeFireSideEvent(phase) {
  const roll = Math.random();

  if (roll < 0.05) {
    await fireChitPass();
  } else if (roll < 0.15 && phase === 'qa') {
    await firePeerDebate();
  } else if (roll < 0.25) {
    await fireDistractionShift();
  }
}

async function fireChitPass() {
  const p1 = peersRef[Math.floor(Math.random() * peersRef.length)];
  const p2 = peersRef.find(p => p !== p1);
  if (!p1 || !p2) return;

  // Animate — brief distraction
  const prev1 = p1.animState, prev2 = p2.animState;
  setPeerState(p1, 'DISTRACTED');
  setPeerState(p2, 'DISTRACTED');
  await delay(2500);
  setPeerState(p1, prev1);
  setPeerState(p2, prev2);
}

async function firePeerDebate() {
  const debaters = peersRef.filter(p => p.level !== 'struggling').slice(0, 2);
  if (debaters.length < 2) return;

  setPeerState(debaters[0], 'ANSWERING');
  await delay(1200);
  setPeerState(debaters[0], 'ENGAGED');
  setPeerState(debaters[1], 'ANSWERING');
  await delay(1200);
  setPeerState(debaters[1], 'ENGAGED');
}

async function fireDistractionShift() {
  const engaged = peersRef.filter(p => p.animState === 'ENGAGED');
  if (!engaged.length) return;
  const target = engaged[Math.floor(Math.random() * engaged.length)];
  setPeerState(target, 'DISTRACTED');
  await delay(4000 + Math.random() * 3000);
  setPeerState(target, 'ENGAGED');
}

// ─── Interaction handler (called by controls.js raycaster) ───────────────

export function handleInteraction(obj, peers, screenPos) {
  const type = obj?.userData?.type;
  if (!type) return;

  dismissAllBubbles();

  switch (type) {
    case 'blackboard':
      openBoardZoom(state.conceptLabel);
      break;

    case 'locker':
      openNotes();
      break;

    case 'player_desk':
      if (state.phase === 'coldcall') {
        promptPlayerAnswer().then(ans => {
          state.playerAnswer = ans;
        });
      } else {
        showDialogue('Your Desk', 'The teacher hasn\'t called on you yet. Pay attention!');
      }
      break;

    case 'teacher':
    case 'teacher_desk':
      if (state.isActive) {
        showDialogue('Professor Chen', 'Please hold your questions for now. We\'ll get to everyone.');
      }
      break;

    case 'peer': {
      const name = obj.userData?.name || obj.parent?.userData?.name;
      if (!name) return;
      const peer = peers.find(p => p.name === name);
      if (!peer) return;
      // Show fallback immediately, then upgrade to LLM-generated thought
      const fallbackBubble = getPeerBubble(name, state.conceptLabel);
      if (screenPos) {
        showThoughtBubble(name, fallbackBubble, screenPos);
        const pdfCtx = state.subject
          ? SUBJECTS[state.subject]?.concepts[state.conceptKey]?.pdfContext || null
          : null;
        generatePeerDoubt(name, peer.level, state.conceptLabel || 'class topic', pdfCtx)
          .then(thought => updateThoughtBubble(name, thought));
      }
      break;
    }

    default:
      break;
  }
}

// ─── Autonomous doubt loop ────────────────────────────────────────────────
// Periodically pops a thought bubble above a random peer, calibrated to their
// intelligence level, during the active lesson.

let _doubtTimer = null;

function startDoubtLoop() {
  stopDoubtLoop();
  // First doubt fires 6–12 s after session starts
  scheduleNextDoubt(6000 + Math.random() * 6000);
}

function stopDoubtLoop() {
  if (_doubtTimer) { clearTimeout(_doubtTimer); _doubtTimer = null; }
}

function scheduleNextDoubt(ms) {
  _doubtTimer = setTimeout(fireDoubt, ms);
}

async function fireDoubt() {
  // Only show doubts during active teaching phases — not before class starts
  const teachingPhases = ['lecture', 'qa', 'coldcall'];
  if (!state.isActive || !teachingPhases.includes(state.phase)) {
    scheduleNextDoubt(4000 + Math.random() * 4000);
    return;
  }
  if (!rendererRef || !cameraRef || !peersRef.length) return;

  // Pick a random peer (bias toward non-sleeping, non-answering)
  const candidates = peersRef.filter(p => p.animState !== 'SLEEPING' && p.animState !== 'ANSWERING');
  const pool = candidates.length ? candidates : peersRef;
  const peer = pool[Math.floor(Math.random() * pool.length)];

  // Project peer head world-position to screen
  const worldPos = new THREE.Vector3();
  peer.head.getWorldPosition(worldPos);
  worldPos.y += 0.3; // float bubble above head
  const proj = worldPos.clone().project(cameraRef);
  const sx = (proj.x * 0.5 + 0.5) * window.innerWidth;
  const sy = (-proj.y * 0.5 + 0.5) * window.innerHeight;

  // Skip if peer is behind the player (clipped out of view)
  if (proj.z > 1) {
    scheduleNextDoubt(5000 + Math.random() * 6000);
    return;
  }

  // Show fallback immediately, then silently swap with LLM-generated thought
  const fallback = getPeerBubble(peer.name, state.conceptLabel);
  showThoughtBubble(peer.name, fallback, { x: sx, y: sy });

  const pdfCtx = state.subject
    ? SUBJECTS[state.subject]?.concepts[state.conceptKey]?.pdfContext || null
    : null;

  // Only call LLM for doubt generation if we have a concept loaded
  if (state.conceptLabel) {
    generatePeerDoubt(peer.name, peer.level, state.conceptLabel, pdfCtx)
      .then(thought => updateThoughtBubble(peer.name, thought));
  }

  // Next doubt in 12–22 seconds (give teacher room to speak)
  scheduleNextDoubt(12000 + Math.random() * 10000);
}

// ─── Utility ──────────────────────────────────────────────────────────────

function delay(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function getTimeOfDay() {
  const h = new Date().getHours();
  if (h < 12) return 'morning';
  if (h < 17) return 'afternoon';
  return 'evening';
}
