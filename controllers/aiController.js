// controllers/aiController.js
// AI-powered features: summarise, Q&A, recommendations, auto-tagging.
//
// Uses the Anthropic API. Add your key to .env as:
//   ANTHROPIC_API_KEY=sk-ant-...
// (Node 18+ has global fetch built in, so no extra HTTP library is needed.)

const Article = require('../models/Article');
const History = require('../models/History');

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-sonnet-4-6';

async function callClaude(prompt) {
    if (!process.env.ANTHROPIC_API_KEY) {
        const err = new Error('ANTHROPIC_API_KEY is not set in .env');
        err.status = 500;
        throw err;
    }

    const response = await fetch(ANTHROPIC_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-api-key': process.env.ANTHROPIC_API_KEY,
            'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
            model: MODEL,
            max_tokens: 1000,
            messages: [{ role: 'user', content: prompt }],
        }),
    });

    if (!response.ok) {
        const errText = await response.text();
        const err = new Error(`Anthropic API error: ${errText}`);
        err.status = 502;
        throw err;
    }

    const data = await response.json();
    return data.content
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('\n');
}

exports.summarizeArticle = async (req, res) => {
    try {
        const { articleId } = req.params;
        const article = await Article.findById(articleId);
        if (!article) return res.status(404).json({ error: 'Article not found' });

        const summary = await callClaude(
            `Summarise the following article in 3-4 concise sentences.\n\nTitle: ${article.title}\n\n${article.content}`
        );

        res.status(200).json({ articleId, summary });
    } catch (err) {
        res.status(err.status || 500).json({ error: err.message });
    }
};

exports.askAboutArticle = async (req, res) => {
    try {
        const { articleId } = req.params;
        const { question } = req.body;
        if (!question)
            return res.status(400).json({ error: 'A question is required' });

        const article = await Article.findById(articleId);
        if (!article) return res.status(404).json({ error: 'Article not found' });

        const answer = await callClaude(
            `Answer the question using only the article content below. If the answer isn't in the article, say so.\n\nArticle title: ${article.title}\n\n${article.content}\n\nQuestion: ${question}`
        );

        res.status(200).json({ articleId, question, answer });
    } catch (err) {
        res.status(err.status || 500).json({ error: err.message });
    }
};

exports.getRecommendations = async (req, res) => {
    try {
        // Base recommendations on the user's most recently viewed articles
        const recent = await History.find({ userId: req.user.id })
            .sort({ viewedAt: -1 })
            .limit(5);

        if (recent.length === 0) {
            return res.status(200).json({ message: 'No reading history yet', recommendations: [] });
        }

        const recentIds = recent.map((h) => h.articleId);
        // Simple content-based fallback: most recent articles the user hasn't already read,
        // in the same category as their last-read article.
        const lastArticle = await Article.findById(recentIds[0]).catch(() => null);

        const filter = { _id: { $nin: recentIds } };
        if (lastArticle) filter.category = lastArticle.category;

        const recommendations = await Article.find(filter).sort({ createdAt: -1 }).limit(5);
        res.status(200).json({ recommendations });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.autoTagArticle = async (req, res) => {
    try {
        const { articleId } = req.params;
        const article = await Article.findById(articleId);
        if (!article) return res.status(404).json({ error: 'Article not found' });

        const raw = await callClaude(
            `Suggest 3-6 short topic tags for this article. Respond with ONLY a JSON array of strings, nothing else.\n\nTitle: ${article.title}\n\n${article.content}`
        );

        let tags;
        try {
            tags = JSON.parse(raw.replace(/```json|```/g, '').trim());
        } catch {
            tags = [];
        }

        res.status(200).json({ articleId, tags });
    } catch (err) {
        res.status(err.status || 500).json({ error: err.message });
    }
};
