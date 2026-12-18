import { ApiError, notFound } from "../lib/api-error.js";

let writeQueue = Promise.resolve();

async function withWriteLock(operation) {
  const previous = writeQueue;
  let release;
  writeQueue = new Promise((resolve) => {
    release = resolve;
  });

  await previous;
  try {
    return await operation();
  } finally {
    release();
  }
}

function normalizeDuplicateTerm(term) {
  return term.trim().replace(/[A-Z]/g, (character) => character.toLowerCase());
}

async function assertTermAvailable(transaction, term, excludedId) {
  const normalizedTerm = normalizeDuplicateTerm(term);
  const activeKeywords = await transaction.keyword.findMany({
    where: { deletedAt: null },
    select: { id: true, term: true }
  });

  if (activeKeywords.some((keyword) => (
    keyword.id !== excludedId
    && normalizeDuplicateTerm(keyword.term) === normalizedTerm
  ))) {
    throw new ApiError(409, "KEYWORD_EXISTS", "A keyword with the same term already exists.");
  }
}

export async function listKeywords(prisma, includeDisabled) {
  return prisma.keyword.findMany({
    where: {
      deletedAt: null,
      ...(includeDisabled ? {} : { enabled: true })
    },
    orderBy: {
      createdAt: "desc"
    }
  });
}

export async function getKeyword(prisma, id) {
  const keyword = await prisma.keyword.findFirst({
    where: {
      id,
      deletedAt: null
    }
  });

  if (!keyword) {
    throw notFound("Keyword");
  }

  return keyword;
}

export async function createKeyword(prisma, data) {
  return withWriteLock(() => prisma.$transaction(async (transaction) => {
    const term = data.term.trim();
    await assertTermAvailable(transaction, term);
    return transaction.keyword.create({
      data: { ...data, term }
    });
  }));
}

export async function updateKeyword(prisma, id, data) {
  return withWriteLock(() => prisma.$transaction(async (transaction) => {
    const existing = await transaction.keyword.findFirst({
      where: {
        id,
        deletedAt: null
      }
    });

    if (!existing) {
      throw notFound("Keyword");
    }

    const updateData = data.term === undefined
      ? data
      : { ...data, term: data.term.trim() };
    if (updateData.term !== undefined) {
      await assertTermAvailable(transaction, updateData.term, id);
    }

    const updated = await transaction.keyword.update({
      where: { id },
      data: updateData
    });

    if (updateData.term !== undefined && updateData.term !== existing.term) {
      await transaction.keywordVariant.deleteMany({
        where: { keywordId: id }
      });
    }

    return updated;
  }));
}

export async function softDeleteKeyword(prisma, id) {
  const deletedAt = new Date();
  const result = await prisma.keyword.updateMany({
    where: {
      id,
      deletedAt: null
    },
    data: {
      enabled: false,
      deletedAt
    }
  });

  if (result.count === 0) {
    throw notFound("Keyword");
  }

  return { id, deletedAt };
}

