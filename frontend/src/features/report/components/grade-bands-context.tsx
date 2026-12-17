"use client";

import { createContext, useContext } from "react";
import { DEFAULT_GRADE_BANDS, type GradeBand } from "../utils/grade-bands";

export type GradeColours = {
  bands: readonly GradeBand[];
  /** Where the reader can change the colours; only a Recruiter can. */
  editHref: string | null;
};

export const GradeColoursContext = createContext<GradeColours>({
  bands: DEFAULT_GRADE_BANDS,
  editHref: null,
});

export const useGradeColours = () => useContext(GradeColoursContext);
