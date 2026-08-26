import type { ProcedureType } from "@/lib/types";

/** Friendly display names for procedure types, shared by the web UI and the PDF. */
export const PROCEDURE_LABELS: Record<ProcedureType, string> = {
  FILLING: "Composite Filling",
  CROWN: "Ceramic Crown",
  BRIDGE: "Fixed Bridge",
  VENEER: "Porcelain Veneer",
  IMPLANT: "Dental Implant",
  ABUTMENT: "Implant Abutment & Crown",
  ROOT_CANAL: "Root Canal Treatment",
  EXTRACTION: "Extraction",
  BONE_GRAFT: "Bone Graft",
  SCALE_AND_POLISH: "Scale & Polish",
  WHITENING: "Professional Whitening",
  ORTHODONTIC_ALIGNER: "Orthodontic Aligner",
};
