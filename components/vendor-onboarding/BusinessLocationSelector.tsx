"use client";

import { useState } from "react";

type PlaceSuggestion = {
  placeId: string;
  label: string;
  mainText: string;
  secondaryText: string;
};

type ResolvedPlace = {
  placeId: string;
  displayName: string;
  formattedAddress: string;
  latitude: number;
  longitude: number;
  countryCode: string;
  localityText: string;
  adminAreaText: string;
};

type Locality = {
  id: string;
  name: string;
  localityType: string | null;
  lgaName: string;
  lcdaName: string;
};

type VerificationResult = {
  verified: boolean;
  address: string;
  googlePlaceId?: string;
  latitude?: number;
  longitude?: number;
  localityId?: string;
  localityName?: string;
  lcdaName?: string;
  lgaName?: string;
};

export default function BusinessLocationSelector({
  onVerified,
}: {
  onVerified: (result: VerificationResult) => void;
}) {
  const [addressQuery, setAddressQuery] = useState("");
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [place, setPlace] = useState<ResolvedPlace | null>(null);
  const [localityQuery, setLocalityQuery] = useState("");
  const [localities, setLocalities] = useState<Locality[]>([]);
  const [localityId, setLocalityId] = useState("");
  const [sessionToken, setSessionToken] = useState("");
  const [busy, setBusy] = useState<"places" | "resolve" | "localities" | "verify" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [verified, setVerified] = useState(¶»§q«^