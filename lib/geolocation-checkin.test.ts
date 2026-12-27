import { describe, it, expect } from "vitest";
import { distanceMeters, findArrivalMatch } from "./geolocation-checkin";

describe("distanceMeters", () => {
  it("computes a known distance between two coordinate pairs within 1 meter of the expected haversine result", () => {
    // Same longitude: the general haversine formula reduces exactly to the
    // meridian-arc length R * delta-lat(radians) when dLng = 0, an
    // independent closed-form check of the formula's scaling/trig handling
    // rather than a tautological re-use of the implementation under test.
    const a = { lat: 55.6761, lng: 12.5683 };
    const b = { lat: 55.6861, lng: 12.5683 };
    const EARTH_RADIUS_METERS = 6371000;
    const expected = EARTH_RADIUS_METERS * ((b.lat - a.lat) * (Math.PI / 180));

    expect(Math.abs(distanceMeters(a, b) - expected)).toBeLessThan(1);
  });
});

describe("findArrivalMatch", () => {
  const position = { lat: 55.6761, lng: 12.5683 };

  it("returns the nearest candidate within 150 meters", () => {
    const candidates = [
      { projectId: 1, projectName: "Fjernt projekt", lat: 55.68, lng: 12.6 },
      // ~50m north of position - well within 150m.
      { projectId: 2, projectName: "Tæt projekt", lat: 55.67655, lng: 12.5683 },
      // ~110m north of position - also within 150m, but farther than #2.
      { projectId: 3, projectName: "Næsten lige så tæt", lat: 55.67709, lng: 12.5683 },
    ];

    expect(findArrivalMatch(position, candidates)).toEqual({ projectId: 2, projectName: "Tæt projekt" });
  });

  it("returns null when no candidate is within 150 meters", () => {
    const candidates = [
      { projectId: 1, projectName: "Fjernt projekt", lat: 55.7, lng: 12.6 },
      { projectId: 2, projectName: "Også fjernt", lat: 55.5, lng: 12.4 },
    ];

    expect(findArrivalMatch(position, candidates)).toBeNull();
  });

  it("returns null when candidates is empty", () => {
    expect(findArrivalMatch(position, [])).toBeNull();
  });
});
