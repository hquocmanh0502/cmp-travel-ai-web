const { moderate } = require('./localModeration');

/**
 * Phan loai reply/binh luan spam - doc hai.
 *
 * Truoc day goi BERT tren api-inference.huggingface.co (ten mien da ngung) va
 * Detoxify qua Python (khong chay tren may demo) -> moi noi dung deu "sach".
 * Gio dung bo loc cuc bo services/localModeration.js: khong mang, khong Python,
 * ket qua giu nguyen dang { isSpam, label, confidence, toxicity_detected, toxic_type, ... }.
 */
class ReplySpamDetectionService {
    /**
     * @param {string} text
     * @returns {Promise<Object>} { isSpam, isToxic, label, confidence, toxicity_detected, toxic_type, reasons, modelUsed, ... }
     */
    async classifyReply(text) {
        return { ...moderate(text), originalText: text };
    }

    /**
     * Batch classify multiple replies
     * @param {Array<string>} texts - Array of reply texts
     * @returns {Array<Object>} Array of classification results
     */
    async classifyBatch(texts) {
        const results = [];
        
        for (const text of texts) {
            try {
                const result = await this.classifyReply(text);
                results.push(result);
                
                // Add small delay to avoid rate limiting
                await this.delay(100);
            } catch (error) {
                console.error(`Error classifying text: ${text.slice(0, 50)}...`, error.message);
                results.push({
                    isSpam: false,
                    label: 'error',
                    confidence: 0,
                    originalText: text,
                    error: error.message,
                    processedAt: new Date()
                });
            }
        }
        
        return results;
    }

    /**
     * Get spam detection statistics
     * @param {Array<Object>} classifications - Array of classification results
     * @returns {Object} Statistics summary
     */
    getStatistics(classifications) {
        const total = classifications.length;
        const spam = classifications.filter(c => c.isSpam).length;
        const ham = total - spam;
        const avgConfidence = classifications.reduce((sum, c) => sum + c.confidence, 0) / total;

        return {
            total,
            spam,
            ham,
            spamPercentage: ((spam / total) * 100).toFixed(2),
            hamPercentage: ((ham / total) * 100).toFixed(2),
            averageConfidence: avgConfidence.toFixed(3)
        };
    }

    /**
     * Helper delay function
     * @param {number} ms - Milliseconds to delay
     */
    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}

module.exports = new ReplySpamDetectionService();