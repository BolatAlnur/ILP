// Custom CommonJS module holding initial LexiLearn dyslexia-friendly study materials

const initialMaterials = [
  {
    id: 101,
    title: 'Cellular Respiration & ATP Synthesis',
    subject: 'Biology 101',
    readingLevel: 'Beginner',
    estimatedMinutes: 12,
    isSimplified: true,
    audioAvailable: true,
    excerpt:
      'Mitochondria act as the power stations of eukaryotic cells. By breaking down glucose molecules through glycolysis, the citric acid cycle, and oxidative phosphorylation, they synthesize adenosine triphosphate (ATP), the chemical energy currency that fuels muscle contraction, active transport, and neural signaling.'
  },
  {
    id: 102,
    title: 'Keynesian Macroeconomics & Fiscal Policy',
    subject: 'Economics 204',
    readingLevel: 'Intermediate',
    estimatedMinutes: 18,
    isSimplified: true,
    audioAvailable: false,
    excerpt:
      'Keynesian macroeconomic theory contends that aggregate demand is the primary determinant of short-run economic output and employment. During prolonged recessions, countercyclical fiscal interventions such as targeted public expenditure and temporary tax reductions can stimulate consumption and mitigate involuntary unemployment.'
  },
  {
    id: 103,
    title: 'Algorithmic Complexity & Big-O Notation',
    subject: 'Computer Science',
    readingLevel: 'Intermediate',
    estimatedMinutes: 15,
    isSimplified: false,
    audioAvailable: true,
    excerpt:
      'Asymptotic analysis evaluates how an algorithm scales as input size grows arbitrarily large. Big-O notation characterizes the upper bound of execution time or memory consumption, allowing software engineers to distinguish efficient logarithmic or linear procedures from intractable quadratic or exponential computations.'
  },
  {
    id: 104,
    title: 'Cognitive Load Theory in Neurodivergent Learning',
    subject: 'Psychology 102',
    readingLevel: 'Advanced',
    estimatedMinutes: 22,
    isSimplified: true,
    audioAvailable: true,
    excerpt:
      'Phonological processing deficits in neurodivergent learners frequently reduce orthographic-to-phonological decoding efficiency, increasing extraneous working memory taxation during timed academic reading. Multimodal scaffolding, generous typography spacing, and plain-language summaries lower cognitive load and improve comprehension.'
  }
];

module.exports = {
  initialMaterials
};
