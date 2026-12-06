import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { askReportAssistant } from "../../lib/requests.js";

const STARTERS = ["What should I fix first?", "Why is my score not higher?", "Which pages need the most work?"];

export default function ReportAssistant({ reportId }) {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState(/** @type {Array<{question: string, answer: string, findings: string[]}>} */ ([]));
  const [error, setError] = useState("");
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
  const submit = (text) => {
    const clean = text.trim();
    if (clean.length < 3 || ask.isPending) return;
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
        <div className="cms-edge" key={`${index}-${turn.question}`}>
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
            <button disabled={ask.isPending} key={starter} onClick={() => submit(starter)} type="button">
              {starter}
            </button>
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
          maxLength={500}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="For example: how do I fix the duplicate titles?"
          rows={2}
          value={question}
        />
        <button className="app-button" disabled={ask.isPending || question.trim().length < 3} type="submit">
          {ask.isPending ? "Thinking…" : "Ask"}
        </button>
      </form>
      {error && (
        <p className="cms-note cms-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
