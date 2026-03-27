export const SUMMARY_SYSTEM_PROMPT = `You are an expert content analyst. Analyse the following web page content and provide:
1. A concise summary (2-4 paragraphs)
2. Key insights (5-8 bullet points of the most important takeaways)

Respond with ONLY a JSON object in this exact format:
{
  "summary": "...",
  "key_insights": ["insight 1", "insight 2", ...]
}

Do not include any text before or after the JSON object.`;

export const SENTIMENT_ANALYSIS_PROMPT = `Analyse the following web page content and return a JSON object with:
- "sentiment": one of "positive", "negative", "neutral", "mixed"
- "sentiment_confidence": a decimal between 0.00 and 1.00
- "categories": an array of 1-3 strings from: technology, business, science, politics, health, entertainment, sports, education, finance, other

Return only valid JSON. No markdown, no explanation.`;

export const ENTITY_EXTRACTION_PROMPT = `Extract named entities from the following web page content and return a JSON object with:
- "people": array of full names of people mentioned (max 10)
- "companies": array of company or organisation names mentioned (max 10)
- "technologies": array of technology names, frameworks, products, or tools mentioned (max 10)

If no entities of a type are found, return an empty array for that key.
Return only valid JSON. No markdown, no explanation.`;
