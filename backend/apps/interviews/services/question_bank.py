INTERVIEW_CATEGORIES = [
    {'id': 'hr', 'label': 'HR Interview', 'group': 'General'},
    {'id': 'behavioral', 'label': 'Behavioral Interview', 'group': 'General'},
    {'id': 'technical', 'label': 'Technical Interview', 'group': 'Engineering'},
    {'id': 'software_engineering', 'label': 'Software Engineering', 'group': 'Engineering'},
    {'id': 'python', 'label': 'Python Developer', 'group': 'Engineering'},
    {'id': 'frontend', 'label': 'Frontend Developer', 'group': 'Engineering'},
    {'id': 'backend', 'label': 'Backend Developer', 'group': 'Engineering'},
    {'id': 'fullstack', 'label': 'Full Stack Developer', 'group': 'Engineering'},
    {'id': 'ai_ml', 'label': 'AI / ML Interview', 'group': 'Data & AI'},
    {'id': 'data_science', 'label': 'Data Science', 'group': 'Data & AI'},
    {'id': 'database', 'label': 'Database & SQL', 'group': 'Engineering'},
    {'id': 'system_design', 'label': 'System Design', 'group': 'Engineering'},
    {'id': 'coding', 'label': 'Coding Interview', 'group': 'Engineering'},
    {'id': 'cloud', 'label': 'Cloud Computing', 'group': 'Infrastructure'},
    {'id': 'devops', 'label': 'DevOps & SRE', 'group': 'Infrastructure'},
    {'id': 'cybersecurity', 'label': 'Cybersecurity', 'group': 'Infrastructure'},
    {'id': 'resume_based', 'label': 'Resume-Based Interview', 'group': 'Career'},
    {'id': 'company_specific', 'label': 'Company-Specific', 'group': 'Career'},
    {'id': 'campus_placement', 'label': 'Campus Placement', 'group': 'Career'},
    {'id': 'internship', 'label': 'Internship Interview', 'group': 'Career'},
    {'id': 'university_admission', 'label': 'University Admission', 'group': 'Academic'},
    {'id': 'scholarship', 'label': 'Scholarship Interview', 'group': 'Academic'},
    {'id': 'ielts_speaking', 'label': 'IELTS Speaking Practice', 'group': 'Academic'},
    {'id': 'group_discussion', 'label': 'Group Discussion Simulation', 'group': 'Career'},
    {'id': 'custom', 'label': 'Custom Interview', 'group': 'General'},
]

VALID_CATEGORY_IDS = frozenset(c['id'] for c in INTERVIEW_CATEGORIES)

FALLBACK_QUESTIONS = {
    'hr': [
        'Tell me about yourself and what motivated you to apply for this role.',
        'What are your greatest strengths, and can you share an example of applying one?',
        'Describe a challenging situation you faced and how you handled it.',
        'Tell me about a time you worked effectively in a team with differing opinions.',
        'Where do you see yourself growing professionally over the next three years?',
    ],
    'behavioral': [
        'Describe a time when you had to meet a tight deadline under pressure.',
        'Tell me about a mistake you made on a project and what you learned from it.',
        'Share an example of when you took initiative without being asked.',
        'Describe a situation where you resolved a conflict with a teammate.',
        'Give an example of a goal you set and the steps you took to achieve it.',
    ],
    'python': [
        'Explain the difference between lists and tuples in Python and when to use each.',
        'How does exception handling work in Python, and why should you avoid bare except blocks?',
        'What are Python decorators? Walk through a practical use case.',
        'Explain generators and how yield improves memory efficiency.',
        'How does Python manage memory and garbage collection?',
    ],
    'ai_ml': [
        'Explain the difference between supervised, unsupervised, and reinforcement learning.',
        'What is overfitting, how do you detect it, and how do you mitigate it?',
        'Explain precision, recall, F1-score, and when each metric matters most.',
        'What is cross-validation and why is it preferable to a single train-test split?',
        'Explain gradient descent and the role of the learning rate.',
    ],
    'data_science': [
        'How do you handle missing values and outliers in a real-world dataset?',
        'Explain the bias-variance tradeoff with a concrete example.',
        'What is the difference between correlation and causation?',
        'How would you design an A/B test to evaluate a new product feature?',
        'Walk through how you communicate complex analytical findings to non-technical stakeholders.',
    ],
    'frontend': [
        'Explain the Virtual DOM and reconciliation in React.',
        'How do you optimize rendering performance in a large React application?',
        'Explain the difference between CSS Flexbox and Grid and when to choose each.',
        'How does browser CORS work and how do you handle authentication securely on the client?',
        'How do you ensure accessibility (a11y) across forms, modals, and navigation?',
    ],
    'backend': [
        'Explain RESTful API design principles and proper HTTP status codes.',
        'How do database indexes work, and what are the tradeoffs of adding too many?',
        'Explain authentication vs authorization and how session/token security works.',
        'How do you prevent SQL injection, CSRF, and rate-limit abuse in web APIs?',
        'How would you handle long-running background tasks without blocking HTTP requests?',
    ],
    'fullstack': [
        'Walk through what happens from typing a URL in the browser to seeing the rendered page.',
        'How do you structure state synchronization between frontend UI and backend database?',
        'Describe how you would debug a slow full-stack feature end to end.',
        'How do you design API contracts so frontend and backend evolve safely?',
        'Share a full-stack project you built and explain its architecture.',
    ],
    'system_design': [
        'Design a URL shortener service like bit.ly covering storage, hashing, and scaling.',
        'How would you design a real-time chat application supporting millions of users?',
        'Explain horizontal vs vertical scaling and load balancing strategies.',
        'How do caching layers like Redis improve latency, and how do you handle cache invalidation?',
        'Design a rate limiter for a public API gateway.',
    ],
    'database': [
        'Explain normalization (1NF, 2NF, 3NF) and when denormalization makes sense.',
        'Compare SQL vs NoSQL databases and give ideal use cases for each.',
        'Explain ACID properties and database transaction isolation levels.',
        'What is the difference between INNER JOIN, LEFT JOIN, and a subquery?',
        'How do you diagnose and optimize a slow PostgreSQL query?',
    ],
    'cybersecurity': [
        'Explain the OWASP Top 10 vulnerabilities you consider most critical for web apps.',
        'How do password hashing algorithms like Argon2 or bcrypt protect user credentials?',
        'Explain XSS vs CSRF and how to prevent each.',
        'What is the principle of least privilege in cloud and database security?',
        'Walk through how you would respond to a suspected credential leak.',
    ],
    'cloud': [
        'Compare IaaS, PaaS, and SaaS with practical deployment examples.',
        'How do you design a highly available web service across multiple availability zones?',
        'Explain auto-scaling, health checks, and zero-downtime deployments.',
        'How do you manage environment secrets safely in cloud deployments?',
        'What strategies do you use to control cloud hosting costs?',
    ],
    'devops': [
        'Explain CI/CD pipelines and the key stages from commit to production.',
        'What are Docker containers and how do they differ from virtual machines?',
        'Explain blue-green vs canary deployment strategies.',
        'How do you monitor production services using logs, metrics, and alerts?',
        'Describe how you would recover cleanly from a failed database migration.',
    ],
    'ielts_speaking': [
        'Let us start with Part 1: Could you describe the city or town where you currently live?',
        'What do you enjoy doing in your free time to relax after studying or working?',
        'Describe a book, course, or project that significantly influenced your thinking.',
        'How has technology changed the way students learn over the past decade?',
        'In your opinion, what skills will be most valuable for young professionals in the future?',
    ],
    'university_admission': [
        'Why are you applying to this program and how does it align with your long-term goals?',
        'Describe an academic project or research experience you are proud of.',
        'How will you contribute to the university community outside the classroom?',
        'Tell me about a subject you initially struggled with and how you mastered it.',
        'What challenges do you anticipate during graduate study and how will you manage them?',
    ],
    'scholarship': [
        'Why do you believe you are a strong candidate for this scholarship?',
        'Describe a time you used your skills to create positive impact in your community.',
        'How will receiving this scholarship change your educational or career trajectory?',
        'Tell me about an obstacle you overcame to continue your education.',
        'What do you plan to accomplish in the five years after completing your studies?',
    ],
}

DEFAULT_TECHNICAL_FALLBACK = [
    'Walk me through a technical project you built, focusing on architecture and your specific contributions.',
    'Explain a complex technical concept from your field as if teaching a junior developer.',
    'Describe the toughest bug you solved recently and how you isolated the root cause.',
    'How do you approach testing, code quality, and performance optimization?',
    'What technical tradeoff did you have to make on a recent project?',
]


def get_fallback_question(interview_type: str, sequence: int, asked_texts: set[str] | None = None) -> str:
    key = str(interview_type or 'hr').strip().lower()
    bank = FALLBACK_QUESTIONS.get(key)
    if not bank:
        bank = FALLBACK_QUESTIONS['hr'] if key in ('hr', 'behavioral', 'group_discussion', 'campus_placement', 'internship') else DEFAULT_TECHNICAL_FALLBACK
    asked = {a.strip().lower() for a in (asked_texts or set())}
    for q in bank:
        if q.strip().lower() not in asked:
            return q
    idx = max(0, sequence - 1) % len(bank)
    return bank[idx]
