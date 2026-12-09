// The tech stack a job description mentions, found with patterns (no Claude). Each technology has its own pattern:
// most are case-insensitive, but ones that are also ordinary words ("Go", "React", "Spring", "Swift") must be
// written the way the technology is, so "go-to-market" or "react quickly" don't count.

export type TechCategory = 'LANGUAGES' | 'FRONTEND' | 'BACKEND' | 'DATA' | 'CLOUD_INFRA' | 'AI_ML' | 'MOBILE' | 'TOOLS';

export interface TechItem {
  name: string;
  category: TechCategory;
}

export const TECH_CATEGORY_LABELS: Record<TechCategory, string> = {
  LANGUAGES: 'Languages',
  FRONTEND: 'Frontend',
  BACKEND: 'Backend',
  DATA: 'Data',
  CLOUD_INFRA: 'Cloud & infra',
  AI_ML: 'AI / ML',
  MOBILE: 'Mobile',
  TOOLS: 'Tools',
};

/**
 * A capitalized word that's also an ordinary word ("Go", "Swift", "Spring") counts only in a tech context:
 * after "in/with/using/and/or", or before a comma, slash, bracket or "and/or".
 */
const techWord = (word: string, extra = '') =>
  new RegExp(`(?:(?<=\\b(?:in|with|using|and|or|like)\\s)${word}\\b|\\b${word}(?=\\s*[,/)]|\\s+(?:and|or)\\b)${extra ? `|${extra}` : ''})`);

// [display name, pattern]. A string pattern is matched case-insensitively as a whole word; a RegExp is used as is.
const TECH: Record<TechCategory, [string, string | RegExp][]> = {
  LANGUAGES: [
    ['TypeScript', 'typescript'], ['JavaScript', /\b(javascript|ES20\d\d|ES6)\b/i], ['Python', 'python'], ['Java', /\bJava\b(?!\s*Script)/],
    ['Go', techWord('Go', '\\b[Gg]olang\\b')], ['Rust', /\bRust\b/],
    ['Ruby', /\bRuby\b/], ['Kotlin', 'kotlin'], ['Scala', 'scala'], ['C#', /(^|[^\w])C#/], ['C++', /(^|[^\w])C\+\+/], ['PHP', 'php'],
    ['Elixir', 'elixir'], ['Haskell', 'haskell'], ['Clojure', 'clojure'], ['SQL', /\bSQL\b/], ['Bash', /\b(Bash|shell scripting)\b/i],
  ],
  FRONTEND: [
    ['React', /\bReact(\.js|JS)?\b(?!\s+Native)/], ['Next.js', /\bNext\.?js\b/i], ['Vue', /\bVue(\.js)?\b/], ['Angular', /\bAngular\b/],
    ['Svelte', 'svelte'], ['Redux', 'redux'], ['Tailwind', 'tailwind'], ['GraphQL', 'graphql'], ['HTML/CSS', /\b(HTML5?|CSS3?)\b/],
    ['Webpack', 'webpack'], ['Vite', /\bVite\b/],
  ],
  BACKEND: [
    ['Node.js', /\bNode(\.js|JS)?\b/], ['Django', 'django'], ['Flask', 'flask'], ['FastAPI', 'fastapi'], ['Rails', /\b(Ruby on Rails|Rails)\b/],
    ['Spring', techWord('Spring', '\\bSpring (?:Boot|Framework|Cloud|MVC)\\b')], ['.NET', /(^|\s)\.NET\b/], ['Express', /\bExpress(\.js)?\b/], ['NestJS', 'nestjs'],
    ['gRPC', 'grpc'], ['REST APIs', /\bREST(ful)?\b/], ['Microservices', 'microservices?'],
  ],
  DATA: [
    ['PostgreSQL', /\b(postgres(ql)?)\b/i], ['MySQL', 'mysql'], ['MongoDB', 'mongo(db)?'], ['Redis', 'redis'], ['DynamoDB', 'dynamodb'],
    ['Cassandra', 'cassandra'], ['Elasticsearch', 'elastic(search)?'], ['Kafka', 'kafka'], ['RabbitMQ', 'rabbitmq'], ['Snowflake', /\bSnowflake\b/],
    ['BigQuery', 'bigquery'], ['Redshift', 'redshift'], ['Spark', /\b(Apache )?Spark\b/], ['Airflow', 'airflow'], ['dbt', /\bdbt\b/],
    ['Databricks', 'databricks'], ['ClickHouse', 'clickhouse'],
  ],
  CLOUD_INFRA: [
    ['AWS', /\b(AWS|Amazon Web Services)\b/], ['GCP', /\b(GCP|Google Cloud)\b/], ['Azure', /\bAzure\b/], ['Kubernetes', /\b(kubernetes|k8s)\b/i],
    ['Docker', 'docker'], ['Terraform', 'terraform'], ['Pulumi', 'pulumi'], ['Lambda', /\bLambda\b/], ['CI/CD', /\bCI\s*\/\s*CD\b/i],
    ['GitHub Actions', 'github actions'], ['Datadog', 'datadog'], ['Prometheus', 'prometheus'], ['Grafana', 'grafana'], ['Linux', 'linux'],
    ['Vercel', 'vercel'], ['Cloudflare', 'cloudflare'],
  ],
  AI_ML: [
    ['PyTorch', 'pytorch'], ['TensorFlow', 'tensorflow'], ['LLMs', /\b(LLMs?|large language models?)\b/i], ['scikit-learn', /\b(scikit-learn|sklearn)\b/i],
    ['Pandas', 'pandas'], ['NumPy', 'numpy'], ['Hugging Face', /\bhugging\s*face\b/i], ['RAG', /\bRAG\b/], ['Machine learning', /\b(machine learning|ML)\b/],
  ],
  MOBILE: [
    ['iOS', /\biOS\b/], ['Android', 'android'], ['Swift', techWord('Swift', '\\bSwiftUI\\b')], ['React Native', 'react native'], ['Flutter', 'flutter'],
  ],
  TOOLS: [
    ['Git', /\bGit\b/], ['Jira', /\bJira\b/], ['Figma', 'figma'], ['Storybook', 'storybook'], ['Jest', /\bJest\b/], ['Playwright', /\bPlaywright\b/],
    ['Cypress', /\bCypress\b/], ['Sentry', /\bSentry\b/],
  ],
};

const COMPILED = (Object.entries(TECH) as [TechCategory, [string, string | RegExp][]][]).flatMap(([category, items]) =>
  items.map(([name, pattern]) => ({
    name,
    category,
    re: typeof pattern === 'string' ? new RegExp(`\\b(${pattern})\\b`, 'i') : pattern,
  })),
);

/** Technologies mentioned in a job description, in category order. Empty if there's no description. */
export function techStackOf(description: string | null | undefined): TechItem[] {
  if (!description) return [];
  return COMPILED.filter((t) => t.re.test(description)).map(({ name, category }) => ({ name, category }));
}
