import base from "./posting-required-star.mjs";
export default {
  ...base, name: "posting-details-required",
  selector: "xpath=//*[@id='posting-salary-min']/ancestor::section[1]",
};
