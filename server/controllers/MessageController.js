import mongoose from "mongoose";
import Message from "../models/message.model.js";

const DEFAULT_PAGE_SIZE = 30;
const MAX_PAGE_SIZE = 50;

export const getMessages = async (req, res) => {
    try {
        const { contactId } = req.params;
        const { before } = req.query;
        if (!mongoose.isObjectIdOrHexString(contactId) || (before && !mongoose.isObjectIdOrHexString(before))) {
            return res.status(400).send("Invalid id");
        }
        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
        const cursor = before ? { _id: { $lt: before } } : {};

        // One extra row tells us whether an older page exists.
        const messages = await Message.find({
            $or: [
                { sender: req.userId, recipient: contactId, ...cursor },
                { sender: contactId, recipient: req.userId, ...cursor },
            ],
        })
            .sort({ _id: -1 })
            .limit(limit + 1)
            .lean();

        const hasMore = messages.length > limit;
        return res.status(200).json({ messages: messages.slice(0, limit).reverse(), hasMore });
    } catch (error) {
        console.log({ error });
        return res.status(500).send("Internal server error");
    }
};
