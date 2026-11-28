import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { assert } from "../security.js";
import {
  answerText,
  askContext,
  explainPrompt,
  gradeFromRating,
  isCorrect,
  parseStructured,
  preview,
  ratingFromGrade,
  rewritePrompt,
  schedule,
  scoreQuiz,
} from "../learning.js";
import { groundedPrompt, validateCitations } from "../retrieval.js";
import { resolveEffort } from "../effort.js";

/**
 * Routes for individual messages, sources, artifacts (guides, notes, mindmaps, quizzes, decks)
 * and flashcards (review, explain, ask, regenerate, edit, delete).
 */
export function resourceRoutes({
  db,
  json,
  body,
  audit,
  owned,
  needFor,
  ingestor,
  removeFiles,
  safeArtifact,
  cardView,
  cardPassages,
  cardFocus,
  cardAi,
  readySources,
  passageCitations,
  short,
  idSchema,
  quizAnswer,
  cardAiSchema,
}) {
  return async function handle(req, res, path, user) {
    const method = req.method;
    if (path[0] === "messages" && path.length === 2 && method === "PATCH") {
      const message = owned("messages", path[1], user, "edit");
      const input = z
        .object({ feedback: z.enum(["up", "down"]).nullable() })
        .parse(await body(req));
      assert(message.role === "assistant", 400, "Only answers can be rated.");
      db.run(
        "UPDATE messages SET feedback=? WHERE id=?",
        input.feedback,
        message.id,
      );
      return json(res, { ok: true });
    }
    if (path[0] === "sources") {
      const source = owned("sources", path[1], user, needFor(method));
      if (method === "GET" && path[2] === "file") {
        res.setHeader(
          "Content-Disposition",
          'attachment; filename="source.' + source.format + '"',
        );
        res.setHeader("Content-Type", "application/octet-stream");
        res.end(await readFile(source.path));
        return true;
      }
      if (method === "GET")
        return json(res, {
          source: {
            id: source.id,
            title: source.title,
            status: source.status,
            error: source.error,
          },
          chunks: db.all(
            "SELECT id,ordinal,page,text FROM chunks WHERE source_id=? ORDER BY ordinal",
            source.id,
          ),
        });
      if (method === "POST" && path[2] === "retry") {
        assert(
          ["failed", "cancelled"].includes(source.status),
          409,
          "This source is not ready to retry.",
        );
        db.run(
          "UPDATE jobs SET status='queued',attempts=0,error=NULL WHERE source_id=?",
          source.id,
        );
        db.run(
          "UPDATE sources SET status='queued',error=NULL WHERE id=?",
          source.id,
        );
        return json(res, { ok: true });
      }
      if (method === "POST" && path[2] === "cancel") {
        ingestor.cancel(source.id);
        return json(res, { ok: true });
      }
      if (method === "PATCH") {
        const input = z
          .object({
            title: short.optional(),
            topic: z.string().trim().max(40).optional(),
          })
          .refine((i) => i.title !== undefined || i.topic !== undefined, {
            message: "A title or topic is required.",
          })
          .parse(await body(req));
        db.run(
          "UPDATE sources SET title=?,topic=? WHERE id=?",
          input.title ?? source.title,
          input.topic ?? source.topic ?? "",
          source.id,
        );
        return json(res, { ok: true });
      }
      if (method === "DELETE") {
        ingestor.cancel(source.id);
        db.run("DELETE FROM sources WHERE id=?", source.id);
        await removeFiles([source]);
        return json(res, { ok: true });
      }
    }
    if (path[0] === "artifacts") {
      // Viewers may take a quiz to study; their attempt is scored, not stored.
      const quizAttempt =
        method === "POST" && ["attempt", "check"].includes(path[2]);
      const artifact = owned(
        "artifacts",
        path[1],
        user,
        quizAttempt ? "view" : needFor(method),
      );
      if (method === "GET") return json(res, safeArtifact(artifact));
      if (method === "DELETE") {
        db.run("DELETE FROM artifacts WHERE id=?", artifact.id);
        return json(res, { ok: true });
      }
      if (method === "PATCH") {
        const input = z
          .object({
            title: short.optional(),
            markdown: z.string().max(60000).optional(),
            nodes: z
              .array(
                z.object({
                  id: short,
                  parent: z.string().nullable(),
                  label: short,
                  detail: z.string().max(2000).default(""),
                  refs: z.array(z.number().int().positive()).default([]),
                }),
              )
              .max(60)
              .optional(),
          })
          .refine(
            (i) =>
              i.title !== undefined ||
              i.markdown !== undefined ||
              i.nodes !== undefined,
            { message: "A title, markdown or nodes update is required." },
          )
          .parse(await body(req));
        const nextTitle = input.title ?? artifact.title;
        const renameOnly =
          input.markdown === undefined && input.nodes === undefined;
        if (renameOnly) {
          db.run(
            "UPDATE artifacts SET title=? WHERE id=?",
            nextTitle,
            artifact.id,
          );
          return json(res, { ok: true });
        }
        assert(
          ["note", "guide", "mindmap"].includes(artifact.kind),
          400,
          "This artifact is edited through its study tool.",
        );
        const content = JSON.parse(artifact.content);
        if (input.markdown !== undefined) content.markdown = input.markdown;
        if (input.nodes)
          content.nodes = parseStructured(
            JSON.stringify({ title: nextTitle, nodes: input.nodes }),
            "mindmap",
            JSON.parse(artifact.citations).length,
            false,
          ).nodes;
        db.run(
          "UPDATE artifacts SET title=?,content=? WHERE id=?",
          nextTitle,
          JSON.stringify(content),
          artifact.id,
        );
        return json(res, { ok: true });
      }
      // Practice mode: the answer key stays on the server, and one answer
      // is checked at a time.
      if (method === "POST" && path[2] === "check") {
        assert(artifact.kind === "quiz", 400, "This is not a quiz.");
        const input = z
          .object({
            index: z.number().int().min(0).max(29),
            answer: quizAnswer,
          })
          .parse(await body(req));
        const q = JSON.parse(artifact.content).questions[input.index];
        assert(q, 400, "This question is unavailable.");
        return json(res, {
          correct: isCorrect(q, input.answer),
          answer: q.answer,
          answers: q.answers || [],
          accept: q.accept || [],
          explanation: q.explanation,
          explainWrong: q.explainWrong || {},
          refs: q.refs,
        });
      }
      if (method === "POST" && path[2] === "attempt") {
        assert(artifact.kind === "quiz", 400, "This is not a quiz.");
        const content = JSON.parse(artifact.content);
        const input = z
          .object({
            answers: z.array(quizAnswer.nullable()).max(30),
          })
          .parse(await body(req));
        assert(
          input.answers.length === content.questions.length,
          400,
          "Submit one answer slot per question.",
        );
        const result = scoreQuiz(content.questions, input.answers),
          id = randomUUID();
        if (artifact.access === "view")
          return json(res, { id: null, saved: false, ...result });
        db.run(
          "INSERT INTO quiz_attempts(id,artifact_id,answers,result) VALUES(?,?,?,?)",
          id,
          artifact.id,
          JSON.stringify(input.answers),
          JSON.stringify(result),
        );
        audit(user, "quiz_completed", artifact.id);
        return json(res, { id, ...result });
      }
      if (method === "POST" && path[2] === "flashcards") {
        assert(artifact.kind === "quiz", 400, "This is not a quiz.");
        const content = JSON.parse(artifact.content);
        const input = z
          .object({
            attemptId: idSchema.optional(),
            answers: z.array(quizAnswer.nullable()).max(30).optional(),
          })
          .parse(await body(req));
        let answers = input.answers;
        if (input.attemptId) {
          const attempt = db.get(
            "SELECT answers FROM quiz_attempts WHERE id=? AND artifact_id=?",
            input.attemptId,
            artifact.id,
          );
          assert(attempt, 404, "This quiz attempt is unavailable.");
          answers = JSON.parse(attempt.answers);
        }
        assert(answers, 400, "Send an attemptId or the quiz answers.");
        assert(
          answers.length === content.questions.length,
          400,
          "Submit one answer slot per question.",
        );
        const missed = scoreQuiz(content.questions, answers)
          .results.map((r, i) => ({
            ...r,
            back: answerText(content.questions[i]),
          }))
          .filter((r) => !r.correct);
        assert(
          missed.length,
          400,
          "Nothing was answered incorrectly, so there are no cards to make.",
        );
        const id = randomUUID(),
          title = `Missed: ${artifact.title}`.slice(0, 200),
          cards = missed.map((r) => ({
            front: r.question,
            back: r.back,
            hint: "",
            explanation: r.explanation.slice(0, 2000),
            refs: r.refs,
          }));
        db.transaction(() => {
          db.run(
            "INSERT INTO artifacts(id,notebook_id,kind,title,content,citations) VALUES(?,?,?,?,?,?)",
            id,
            artifact.notebook_id,
            "flashcards",
            title,
            JSON.stringify({ title, cards, spaced: true }),
            artifact.citations,
          );
          cards.forEach((c) =>
            db.run(
              "INSERT INTO cards(id,artifact_id,front,back,hint,explanation,refs,due) VALUES(?,?,?,?,?,?,?,?)",
              randomUUID(),
              id,
              c.front,
              c.back,
              c.hint,
              c.explanation,
              JSON.stringify(c.refs),
              Date.now(),
            ),
          );
        });
        audit(user, "generated_flashcards", id);
        return json(res, { id, count: cards.length }, 201);
      }
      if (method === "POST" && path[2] === "cards") {
        assert(
          artifact.kind === "flashcards",
          400,
          "This is not a flashcard deck.",
        );
        const cardSchema = z.object({
          front: z.string().min(1).max(12000),
          back: z.string().min(1).max(12000),
        });
        const input =
          path[3] === "import"
            ? z
                .object({ cards: z.array(cardSchema).min(1).max(100) })
                .parse(await body(req))
            : cardSchema.parse(await body(req));
        const cards = "cards" in input ? input.cards : [input];
        assert(
          db.get(
            "SELECT COUNT(*) AS count FROM cards WHERE artifact_id=?",
            artifact.id,
          ).count +
            cards.length <=
            1000,
          400,
          "Deck limit reached (1,000 cards).",
        );
        const ids = [];
        db.transaction(() =>
          cards.forEach((c) => {
            const id = randomUUID();
            ids.push(id);
            db.run(
              "INSERT INTO cards(id,artifact_id,front,back,due) VALUES(?,?,?,?,?)",
              id,
              artifact.id,
              c.front,
              c.back,
              Date.now(),
            );
          }),
        );
        return json(res, { id: ids[0], count: ids.length }, 201);
      }
    }
    if (path[0] === "cards") {
      // Viewers may ask for an explanation; nothing of theirs is stored.
      const card = owned(
        "cards",
        path[1],
        user,
        method === "POST" && path[2] === "explain" ? "view" : needFor(method),
      );
      if (method === "POST" && path[2] === "review") {
        const input = z
          .object({
            rating: z.number().int().min(1).max(4).optional(),
            grade: z.number().int().min(0).max(5).optional(),
          })
          .refine((i) => i.rating !== undefined || i.grade !== undefined, {
            message: "A rating from 1 to 4 is required.",
          })
          .parse(await body(req));
        const rating = input.rating ?? ratingFromGrade(input.grade),
          now = Date.now(),
          next = schedule(card, rating, now);
        db.transaction(() => {
          db.run(
            "UPDATE cards SET due=?,interval=?,repetitions=?,lapses=?,stability=?,difficulty=?,last_review=?,last_rating=? WHERE id=?",
            next.due,
            next.interval,
            next.repetitions,
            next.lapses,
            next.stability,
            next.difficulty,
            next.lastReview,
            rating,
            card.id,
          );
          db.run(
            "INSERT INTO card_reviews(id,card_id,grade,rating,interval,created) VALUES(?,?,?,?,?,?)",
            randomUUID(),
            card.id,
            gradeFromRating(rating),
            rating,
            next.interval,
            now,
          );
        });
        audit(user, "card_reviewed", card.id);
        return json(res, {
          ...next,
          rating,
          preview: preview(
            { ...card, ...next, last_review: next.lastReview },
            now,
          ),
        });
      }
      if (method === "POST" && path[2] === "explain") {
        const input = cardAiSchema
          .extend({
            question: z.string().trim().min(1).max(1000).optional(),
            history: z
              .array(
                z.object({
                  role: z.enum(["user", "assistant"]),
                  text: z.string().max(1000),
                }),
              )
              .max(6)
              .default([]),
          })
          .parse(await body(req));
        const cached = card.detail ? JSON.parse(card.detail) : null;
        if (cached && !input.question)
          return json(res, { ...cached, cached: true });
        const artifact = db.get(
          "SELECT * FROM artifacts WHERE id=?",
          card.artifact_id,
        );
        const notebook = db.get(
          "SELECT settings FROM notebooks WHERE id=?",
          artifact.notebook_id,
        );
        const chunks = await cardPassages(card, artifact);
        const system = groundedPrompt(
          chunks,
          {
            ...JSON.parse(notebook.settings),
            ...(input.language ? { language: input.language } : {}),
          },
          chunks.length ? "strict" : "broad",
        );
        if (input.question) {
          let turns = input.history;
          while (turns[0]?.role === "assistant") turns = turns.slice(1);
          const result = await cardAi(res, user, input, {
            effort: resolveEffort(input.effort, {
              kind: "chat",
              message: input.question,
            }),
            system: `${askContext(card, cached)}\n${system}`,
            messages: [
              ...turns.map((t) => ({ role: t.role, content: t.text })),
              { role: "user", content: input.question },
            ],
            maxTokens: 1500,
          });
          assert(result.text.trim(), 502, "The model returned no text.");
          const answer = validateCitations(result.text, chunks);
          audit(user, "card_asked", card.id);
          return json(res, {
            answer,
            citations: passageCitations(
              chunks,
              [...answer.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])),
            ),
          });
        }
        const result = await cardAi(res, user, input, {
          effort: resolveEffort(input.effort, {
            kind: "chat",
            message: card.front,
          }),
          system,
          messages: [
            { role: "user", content: explainPrompt(card, chunks.length > 0) },
          ],
          maxTokens: 2500,
        });
        const detail = parseStructured(result.text, "explain", chunks.length);
        const stored = {
          ...detail,
          citations: passageCitations(chunks, detail.refs),
        };
        if (card.access !== "view")
          db.run(
            "UPDATE cards SET detail=? WHERE id=?",
            JSON.stringify(stored),
            card.id,
          );
        audit(user, "card_explained", card.id);
        return json(res, { ...stored, cached: false });
      }
      if (method === "POST" && path[2] === "regenerate") {
        const input = cardAiSchema
          .extend({ instructions: z.string().max(1000).default("") })
          .parse(await body(req));
        const artifact = db.get(
          "SELECT * FROM artifacts WHERE id=?",
          card.artifact_id,
        );
        const notebook = db.get(
          "SELECT settings FROM notebooks WHERE id=?",
          artifact.notebook_id,
        );
        const live = readySources(artifact.notebook_id);
        const cited = JSON.parse(artifact.citations);
        const own = JSON.parse(card.refs)
          .map((r) => cited[r - 1])
          .filter((c) => c && live.includes(c.sourceId));
        const added = [];
        const chunks = own.length
          ? own.map((c) => cardFocus(card, c))
          : (await cardPassages(card, artifact)).map((c) => {
              const at = cited.findIndex((x) => x.chunkId === c.chunkId);
              if (at >= 0) return { ...c, id: at + 1 };
              const entry = { ...c, id: cited.length + added.length + 1 };
              added.push(entry);
              return entry;
            });
        assert(chunks.length, 400, "No source text is available.");
        const result = await cardAi(res, user, input, {
          effort: resolveEffort(input.effort, {
            kind: "flashcards",
            difficulty: "medium",
          }),
          system: groundedPrompt(
            chunks,
            {
              ...JSON.parse(notebook.settings),
              ...(input.language ? { language: input.language } : {}),
            },
            "strict",
          ),
          messages: [
            {
              role: "user",
              content: rewritePrompt(card, input.instructions),
            },
          ],
          maxTokens: 1500,
        });
        const rewrite = parseStructured(
          result.text,
          "cardRewrite",
          Math.max(...chunks.map((c) => c.id)),
        );
        const refs = rewrite.refs.filter((r) => chunks.some((c) => c.id === r));
        db.transaction(() => {
          if (added.some((c) => refs.includes(c.id)))
            db.run(
              "UPDATE artifacts SET citations=? WHERE id=?",
              JSON.stringify([...cited, ...added]),
              artifact.id,
            );
          db.run(
            "UPDATE cards SET front=?,back=?,hint=?,explanation=?,refs=?,detail=NULL WHERE id=?",
            rewrite.front,
            rewrite.back,
            rewrite.hint,
            rewrite.explanation,
            JSON.stringify(refs),
            card.id,
          );
        });
        audit(user, "card_regenerated", card.id);
        return json(
          res,
          cardView(db.get("SELECT * FROM cards WHERE id=?", card.id)),
        );
      }
      if (method === "PATCH") {
        const input = z
          .object({
            front: z.string().min(1).max(12000).optional(),
            back: z.string().min(1).max(12000).optional(),
            hint: z.string().max(1000).optional(),
            explanation: z.string().max(2000).optional(),
            flagged: z.boolean().optional(),
          })
          .parse(await body(req));
        const front = input.front ?? card.front,
          back = input.back ?? card.back;
        db.run(
          "UPDATE cards SET front=?,back=?,hint=?,explanation=?,flagged=?,detail=? WHERE id=?",
          front,
          back,
          input.hint ?? card.hint,
          input.explanation ?? card.explanation,
          input.flagged === undefined ? card.flagged : Number(input.flagged),
          front !== card.front || back !== card.back ? null : card.detail,
          card.id,
        );
        return json(res, { ok: true });
      }
      if (method === "DELETE") {
        db.run("DELETE FROM cards WHERE id=?", card.id);
        return json(res, { ok: true });
      }
    }
    return false;
  };
}
