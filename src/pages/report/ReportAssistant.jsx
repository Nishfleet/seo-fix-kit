import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { askReportAssistant } from "../../lib/requests.js";
import { tidySpokenQuestion } from "../../lib/spoken-question.js";
import { focusIfLost } from "../../lib/focus-revealed.js";
import { BusyButton } from "../../components/BusyButton.jsx";

const STARTERS = ["What should I fix first?", "Why is my score not higher?", "Which pages need the most work?"];
const MAX_QUESTION = 500;
const VOICE_ERRORS = {
  "not-allowed": "Allow microphone access in your browser to ask by voice.",
  "service-not-allowed": "Allow microphone access in your browser to ask by voice.",
  "no-speech": "We didn't hear anything. Try again, a little closer to the microphone.",
  "audio-capture": "We couldn't find a microphone. Check it's connected, then try again.",
  network: "Voice input needs a connection to your browser's speech service. Type your question instead."
};
/** @returns {any} the browser's speech recognition, where it has one */
const speechRecognition = () =>
  typeof window === "undefined"
    ? null
    : /** @type {any} */ (window).SpeechRecognition || /** @type {any} */ (window).webkitSpeechRecognition || null;

/** @param {{ onText: (text: string) => void, onError: (message: string) => void }} handlers
 * @returns {{ supported: boolean, listening: boolean, toggle: (before: string) => void }} voice input for one box */
function useVoiceInput({ onText, onError }) {
  const [listening, setListening] = useState(false);
  const recognition = useRef(/** @type {any} */ (null));
  const Recognition = speechRecognition();
  useEffect(() => () => recognition.current?.abort(), []);
  const toggle = (before) => {
    if (recognition.current) {
      recognition.current.stop();
      return;
    }
    const listener = new Recognition();
    listener.lang = document.documentElement.lang || navigator.language || "en";
    listener.interimResults = true;
    listener.continuous = false;
    const lead = before.trim() ? `${before.trim()} ` : "";
    listener.onresult = (event) => {
      const heard = Array.from(event.results, (result) => result[0]?.transcript || "").join(" ");
      onText(`${lead}${tidySpokenQuestion(heard)}`.slice(0, MAX_QUESTION));
    };
    listener.onerror = (event) => {
      if (event.error !== "aborted")
        onError(VOICE_ERRORS[event.error] || "Voice input stopped. Type your question instead.");
    };
    listener.onend = () => {
      recognition.current = null;
      setListening(false);
    };
    recognition.current = listener;
    try {
      listener.start();
      setListening(true);
    } catch {
      recognition.current = null;
      onError("Voice input couldn't start. Type your question instead.");
    }
  };
  return { supported: Boolean(Recognition), listening, toggle };
}

export default function ReportAssistant({ reportId }) {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState(/** @type {Array<{question: string, answer: string, findings: string[]}>} */ ([]));
  const [error, setError] = useState("");
  const field = useRef(/** @type {HTMLTextAreaElement | null} */ (null));
  const ask = useMutation({
    mutationFn: (/** @type {string} */ text) =>
      askReportAssistant(reportId, {
        question: text,
        history: turns.slice(-6).map(({ question: q, answer }) => ({ question: q, answer }))
      }),
    onSuccess: (data, text) => {
      setTurns((old) => [...old, { question: text, answer: data.answer, findings: data.findings || [] }]);
      setQuestion("");
    },
    onError: (caught) => setError(caught.message)
  });
  const voice = useVoiceInput({
    onText: (text) => {
      setError("");
      setQuestion(text);
    },
    onError: setError
  });
  const submit = (text) => {
    const clean = text.trim();
    if (ask.isPending) return;
    if (clean.length < 3) {
      field.current?.focus();
      return;
    }
    setError("");
    ask.mutate(clean);
  };
  return (
    <section className="assistant-panel" aria-labelledby="assistant-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">Ask this report</p>
        <h2 id="assistant-heading">Questions about your audit, answered from its findings</h2>
      </div>
      {turns.map((turn, index) => (
        <div className="cms-edge" key={`${index}-${turn.question}`} ref={focusIfLost} tabIndex={-1}>
          <p>
            <strong>{turn.question}</strong>
          </p>
          {turn.answer
            .split(/\n+/)
            .filter(Boolean)
            .map((paragraph, line) => (
              <p key={`${line}-${paragraph.slice(0, 20)}`}>{paragraph}</p>
            ))}
          {turn.findings.length > 0 && <p className="cms-note">Based on: {turn.findings.join(" · ")}</p>}
        </div>
      ))}
      {turns.length === 0 && (
        <div className="severity-filter" role="group" aria-label="Suggested questions">
          {STARTERS.map((starter) => (
            <BusyButton disabled={ask.isPending} key={starter} onClick={() => submit(starter)} type="button">
              {starter}
            </BusyButton>
          ))}
        </div>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit(question);
        }}
      >
        <label htmlFor="assistant-question">Your question</label>
        <textarea
          id="assistant-question"
          maxLength={MAX_QUESTION}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="For example: how do I fix the duplicate titles?"
          ref={field}
          rows={2}
          value={question}
        />
        <div className="cms-edge-actions">
          <BusyButton className="app-button" disabled={ask.isPending} type="submit">
            {ask.isPending ? "Thinking…" : "Ask"}
          </BusyButton>
          {voice.supported && (
            <BusyButton
              aria-pressed={voice.listening}
              className="text-button assistant-voice"
              disabled={ask.isPending}
              onClick={() => voice.toggle(question)}
              title="Uses your browser's speech service"
              type="button"
            >
              {voice.listening ? "Stop listening" : "Ask by voice"}
            </BusyButton>
          )}
        </div>
        {voice.listening && (
          <p className="cms-note" role="status">
            Listening… ask your question, then pause.
          </p>
        )}
      </form>
      {error && (
        <p className="cms-note cms-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
