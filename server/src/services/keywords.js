import { notFound } from "../lib/api-error.js";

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
  return prisma.keyword.create({ data });
}

export async function updateKeyword(prisma, id, data) {
  return prisma.$transaction(async (transaction) => {
    const existing = await transaction.keyword.findFirst({
      where: {
        id,
        deletedAt: null
      }
    });

    if (!existing) {
      throw notFound("Keyword");
    }

    const updated = await transaction.keyword.update({
      where: { id },
      data
    });

    if (data.term !== undefined && data.term !== existing.term) {
      await transaction.keywordVariant.deleteMany({
        where: { keywordId: id }
      });
    }

    return updated;
  });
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

