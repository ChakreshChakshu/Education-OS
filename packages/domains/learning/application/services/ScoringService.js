const crypto = require('crypto');

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function shuffleArray(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function normalizeQuizQuestions(quizConfig) {
  if (!quizConfig) return [];
  if (Array.isArray(quizConfig.questions) && quizConfig.questions.length > 0) {
    return quizConfig.questions.map((q, idx) => ({
      id: q.id || `q_${idx + 1}`,
      questionType: q.questionType || (q.options?.length === 2 ? 'TRUE_FALSE' : 'SINGLE_CHOICE'),
      title: q.title || q.question || '',
      description: q.description || '',
      points: Number(q.points) > 0 ? Number(q.points) : 1,
      explanation: q.explanation || '',
      correct: q.correct || null,
      options: (q.options || []).map((o, optIdx) => ({
        id: o.id || o.key || `opt_${optIdx + 1}`,
        key: o.key || String.fromCharCode(65 + optIdx),
        label: o.label || o.text || '',
        isCorrect:
          o.isCorrect === true ||
          (q.correct !== undefined && (o.key === q.correct || o.id === q.correct))
      }))
    }));
  }

  if (quizConfig.question) {
    const correctKey = quizConfig.correct || quizConfig.correctOption || 'A';
    return [
      {
        id: 'q_legacy_1',
        questionType: 'SINGLE_CHOICE',
        title: quizConfig.question,
        description: '',
        points: Number(quizConfig.totalPoints) > 0 ? Number(quizConfig.totalPoints) : 10,
        explanation: quizConfig.explanation || '',
        correct: correctKey,
        options: (quizConfig.options || []).map((o, optIdx) => ({
          id: o.id || o.key || String.fromCharCode(65 + optIdx),
          key: o.key || String.fromCharCode(65 + optIdx),
          label: o.text || o.label || '',
          isCorrect: (o.key || o.id) === correctKey
        }))
      }
    ];
  }

  return [];
}

function computeContentVersion(quizConfig) {
  const normalized = normalizeQuizQuestions(quizConfig).map((q) => ({
    id: q.id,
    type: q.questionType,
    points: q.points,
    title: q.title,
    options: q.options.map((o) => ({ id: o.id, isCorrect: o.isCorrect }))
  }));
  return crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex').slice(0, 12);
}

function computeGradeMetrics({ marksEarned, maxMarks, passingType = 'percentage', passingValue = 70 }) {
  const safeMax = Number(maxMarks) > 0 ? Number(maxMarks) : 0;
  const safeEarned = Math.max(0, Math.min(safeMax > 0 ? safeMax : Number(marksEarned), Number(marksEarned) || 0));
  const percentage = safeMax > 0 ? round2((safeEarned / safeMax) * 100) : 100;
  const threshold = Number(passingValue) || 0;
  const passed =
    passingType === 'marks' ? safeEarned >= threshold : percentage >= threshold;

  return {
    marksEarned: round2(safeEarned),
    maxMarks: round2(safeMax),
    percentage,
    passed
  };
}

function extractGradeItemConfigFromQuiz(moduleTitle, quizConfig = {}) {
  const questions = normalizeQuizQuestions(quizConfig);
  const sumPoints = questions.reduce((sum, q) => sum + (Number(q.points) || 0), 0);
  const maxMarks = sumPoints > 0 ? sumPoints : Number(quizConfig?.totalPoints) || 10;

  const passingType = quizConfig?.passingType === 'marks' ? 'marks' : 'percentage';
  const rawPassVal =
    quizConfig?.passingValue !== undefined
      ? Number(quizConfig.passingValue)
      : quizConfig?.passingScore !== undefined
        ? Number(quizConfig.passingScore)
        : 70;
  const passingValue = Number.isFinite(rawPassVal) ? rawPassVal : 70;

  const allowedPolicies = ['highest', 'latest', 'average'];
  const scoringPolicy = allowedPolicies.includes(quizConfig?.scoringPolicy)
    ? quizConfig.scoringPolicy
    : 'highest';

  const allowedRules = ['pass', 'submit', 'none'];
  const completionRule = allowedRules.includes(quizConfig?.completionRule)
    ? quizConfig.completionRule
    : 'pass';

  return {
    title: quizConfig?.title || moduleTitle || 'Quiz Assessment',
    maxMarks: round2(maxMarks),
    passingType,
    passingValue: round2(passingValue),
    scoringPolicy,
    completionRule,
    isActive: quizConfig?.isActive !== undefined ? Boolean(quizConfig.isActive) : true
  };
}

function stripQuizForStudent(quizConfig) {
  if (!quizConfig) return null;
  const rawQuestions = normalizeQuizQuestions(quizConfig);
  const processed = quizConfig.shuffleQuestions ? shuffleArray(rawQuestions) : [...rawQuestions];

  const securedQuestions = processed.map((q) => {
    let options = q.options.map((o) => ({
      id: o.id,
      key: o.key,
      label: o.label
    }));
    if (quizConfig.shuffleOptions) {
      options = shuffleArray(options).map((o, idx) => ({
        ...o,
        key: String.fromCharCode(65 + idx)
      }));
    }
    return {
      id: q.id,
      questionType: q.questionType,
      title: q.title,
      description: q.description || '',
      points: q.points,
      options
    };
  });

  const maxMarks = rawQuestions.reduce((s, q) => s + q.points, 0) || Number(quizConfig.totalPoints) || 10;

  return {
    title: quizConfig.title || 'Knowledge Assessment',
    description: quizConfig.description || 'Answer all questions and submit for automated grading.',
    timeLimitMinutes: Number(quizConfig.timeLimitMinutes ?? quizConfig.timeLimit ?? 0) || 0,
    passingType: quizConfig.passingType === 'marks' ? 'marks' : 'percentage',
    passingValue: Number(quizConfig.passingValue ?? quizConfig.passingScore ?? 70),
    passingScore: Number(quizConfig.passingScore ?? quizConfig.passingValue ?? 70),
    maxAttempts: quizConfig.maxAttempts !== undefined ? Number(quizConfig.maxAttempts) : 3,
    scoringPolicy: quizConfig.scoringPolicy || 'highest',
    completionRule: quizConfig.completionRule || 'pass',
    totalPoints: maxMarks,
    questions: securedQuestions
  };
}

function evaluateQuizAnswers({ quizConfig, answers = {}, gradeItem }) {
  const questions = normalizeQuizQuestions(quizConfig);
  let totalPointsAvailable = 0;
  let totalPointsEarned = 0;
  const questionSnapshots = [];

  for (const q of questions) {
    totalPointsAvailable += q.points;
    const correctOptionIds = q.options.filter((o) => o.isCorrect).map((o) => o.id);
    const rawAns = answers[q.id];
    const studentSelectedIds = Array.isArray(rawAns)
      ? rawAns.map(String)
      : rawAns !== undefined && rawAns !== null
        ? [String(rawAns)]
        : [];

    let isCorrect = false;
    if (q.questionType === 'MULTIPLE_CHOICE') {
      const allCorrectChosen = correctOptionIds.every((id) => studentSelectedIds.includes(id));
      const noIncorrectChosen = studentSelectedIds.every((id) => correctOptionIds.includes(id));
      isCorrect = correctOptionIds.length > 0 && allCorrectChosen && noIncorrectChosen;
    } else {
      isCorrect = studentSelectedIds.length === 1 && correctOptionIds.includes(studentSelectedIds[0]);
    }

    const pointsAwarded = isCorrect ? q.points : 0;
    totalPointsEarned += pointsAwarded;

    questionSnapshots.push({
      questionId: q.id,
      questionType: q.questionType,
      questionTitle: q.title,
      pointsAvailable: q.points,
      pointsAwarded,
      isCorrect,
      studentSelectedIds,
      correctOptionIds,
      optionsSnapshot: q.options.map((o) => ({
        id: o.id,
        key: o.key,
        label: o.label,
        isCorrect: correctOptionIds.includes(o.id)
      })),
      explanation: q.explanation || ''
    });
  }

  const maxMarks = totalPointsAvailable > 0 ? totalPointsAvailable : Number(gradeItem?.maxMarks || 1);
  const passingType = gradeItem?.passingType || (quizConfig?.passingType === 'marks' ? 'marks' : 'percentage');
  const passingValue =
    gradeItem?.passingValue !== undefined
      ? Number(gradeItem.passingValue)
      : Number(quizConfig?.passingValue ?? quizConfig?.passingScore ?? 70);

  const metrics = computeGradeMetrics({
    marksEarned: totalPointsEarned,
    maxMarks,
    passingType,
    passingValue
  });

  return {
    ...metrics,
    passingType,
    passingValue,
    contentVersion: computeContentVersion(quizConfig),
    questionSnapshots
  };
}

function resolveEffectiveScore(scoreResults = [], gradeItem = {}) {
  const currentGraded = scoreResults.filter(
    (r) => r && r.isCurrent !== false && r.status === 'graded' && r.marksEarned !== null
  );

  if (currentGraded.length === 0) {
    const pendingOrInProgress = scoreResults.find(
      (r) => r && r.isCurrent !== false && (r.status === 'pending_review' || r.status === 'in_progress')
    );
    return pendingOrInProgress || null;
  }

  const policy = gradeItem.scoringPolicy || 'highest';

  if (policy === 'latest') {
    return [...currentGraded].sort((a, b) => b.attemptNumber - a.attemptNumber)[0];
  }

  if (policy === 'average') {
    const count = currentGraded.length;
    const avgPct = round2(
      currentGraded.reduce((sum, r) => sum + Number(r.percentage || 0), 0) / count
    );
    const avgMarks = round2(
      currentGraded.reduce((sum, r) => sum + Number(r.marksEarned || 0), 0) / count
    );
    const latest = [...currentGraded].sort((a, b) => b.attemptNumber - a.attemptNumber)[0];
    const passingType = gradeItem.passingType || latest.passingType || 'percentage';
    const passingValue = Number(gradeItem.passingValue ?? latest.passingValue ?? 70);
    const passed = passingType === 'marks' ? avgMarks >= passingValue : avgPct >= passingValue;

    return {
      ...latest,
      marksEarned: avgMarks,
      percentage: avgPct,
      passed,
      isAverageAggregate: true,
      attemptCount: count
    };
  }

  // Default: highest non-excluded current score (tie-break by latest attemptNumber)
  return [...currentGraded].sort((a, b) => {
    const pctDiff = Number(b.percentage || 0) - Number(a.percentage || 0);
    if (pctDiff !== 0) return pctDiff;
    const marksDiff = Number(b.marksEarned || 0) - Number(a.marksEarned || 0);
    if (marksDiff !== 0) return marksDiff;
    return b.attemptNumber - a.attemptNumber;
  })[0];
}

module.exports = {
  round2,
  normalizeQuizQuestions,
  computeContentVersion,
  computeGradeMetrics,
  extractGradeItemConfigFromQuiz,
  stripQuizForStudent,
  evaluateQuizAnswers,
  resolveEffectiveScore
};
