/** A reply to a review leaves the Hub without the customer's name, also when it spells the name another way than their Google account (lib/reply-name-rules.ts). */
import test from "node:test";
import assert from "node:assert/strict";
import { namelessReply } from "../lib/reply-name-rules.ts";

test("whoever a reply greets is hidden, however the name is spelled", () => {
  // The name is between two |. The account is called something else.
  for (const reply of [
    // Right after a greeting or a thank you
    "Dear |Asha Rao|, sorry about this.", "dear |Asha|, thank you", "Respected |Asha| ji, thank you", "Hi |Asha|\nThank you for coming", "Hey |Asha| We are glad", "Hi 👋 |Asha|, thank you!", "Good morning |Asha|, thank you", "Shukriya |Asha| ji!", "Dhanyavaad |Asha| ji",
    "Thank you |Asha| bhai...We are glad", "Thank You |Asha| For Your Review!", "Thank You So Much |Asha|!", "Thanks |Asha|", "Thanks a lot |Asha| for coming", "Thank you,|Asha|, for coming", "Thank you, |A R|, for your review", "Thank you |ASHA RAO|, for coming", "Many thanks |Asha|!", "Hello! Thank you |Asha| for your review.",
    // With a title, two people, initials and short forms
    "Dear Mr.|Rao|, thank you", "Dear Prof. |Rao|, thank you", "Dear Customer |Asha Rao|, thank you", "Thank you dear |Asha|, for coming", "Thank you very much Mrs |Asha Rao| for coming", "Dear Mr. & Mrs. |Rao|, thank you", "Dear |Asha and Ravi|, thank you", "Dear |K.Rao|, thank you", "**Hello |K. Rao|! Thank you", "Dear |I. Rao|, thank you", "Thank you |Mohd. Asif| for your review",
    // Later in the sentence, or at its start
    "Hello, |Asha|! Thank you", "⭐ Thank you so much, Mr. |Asha Rao|, for your review!", "Thank you for your 5-star review, |Asha|! ⭐", "Thank you for your review, |Asha| 😊", "Thanks for the kind words, |Asha|", "Thank you for coming, |Asha|\nSee you soon", "Thank you so much, |Asha| - we’re glad", "Thank you for choosing Acme, |Asha| ji!", "Thank you for coming, |Asha| and family!",
    "Sorry about this, |Asha|. Please call us.", "We appreciate your feedback, |Asha|!", "We apologise, |Asha|, for the wait", "We will pass your thanks to Vik, |Asha|!", "We’re so glad you liked it, |Asha|!", "Thank you so much! We’re glad you liked it, |Asha|!", "How can we help you, |Asha|?", "|Asha|, thank you for coming", "|Asha Rao| ji, We are very sorry", "|Asha| ji, aapka dhanyavaad!",
    // Said again later
    "Hi |Asha|! Thank you, |Asha|, for your review. Bye |Asha|", "Dear |Asha Rao|, thank you. Ms |Rao|, please call us.",
    // Hindi
    "|राहुल| जी, आपके शब्दों के लिए धन्यवाद", "नमस्ते |राहुल| जी, फिर आइए", "धन्यवाद |राहुल शर्मा| जी!", "आपके शब्दों के लिए धन्यवाद, |राहुल शर्मा| जी!", "नमस्ते |Asha| जी, धन्यवाद",
  ]) assert.equal(namelessReply(reply.replaceAll("|", ""), "aasharaau"), reply.replace(/\|[^|]*\|/g, "[name]"));
});
test("the account's own name is hidden as before, also as a part of the name", () => {
  assert.equal(namelessReply("Thank you, Asha Rao ji, for coming", "K Rao"), "Thank you, [name] ji, for coming");
  assert.equal(namelessReply("We are open till nine. See you soon, asha.", "Asha Rao"), "We are open till nine. See you soon, [name].");
});
test("a reply that greets nobody by name stays as it is", () => {
  for (const reply of [
    "", "Thank you for your feedback. We value it.", "Thank you, for the kind words, and for coming back.", "Thank you, We value it", "Thank you Please visit again", "Thank you, Come again!", "Thank you, I am glad you liked it", "Thank You For Your Review!", "Thank You So Much For Your Kind Words!", "Thank You Very Much!", "Wow, thank you so much!",
    "Hi, thank you for coming", "Hello, Thanks for coming", "Hi there, thank you", "Hi everyone, thank you", "Dear Customer, thank you", "Dear Valued Customer, thank you", "Dear Sir/Madam, thank you", "Dear Sir or Madam, thank you", "Thank You, Sir!", "We’re sorry to hear this. Please call us.",
    "At Acme, we always try", "Thank you for choosing Acme Stores!", "Thank you for visiting us, Team Acme.", "Thank you,\nBest Regards,\nAcme", "Thanks & Regards, Acme Stores", "We’re glad to serve you in Old Town, Northside.", "Thank you for your review of the Acme K1, K2 and K3.", "ACME THANKS YOU, VISIT AGAIN!",
    "Thank you so much for your 5-star review! ⭐ Vik will be happy to hear it.", "Thank you for your kind words about our technician, Vik!", "Thank you! Our manager, Vik Sen, will call you.", "Thank you. Vik from Acme will call you.", "We’re glad Vik ji helped. Thank you for coming!", "Hi, This is Vik from Acme. Thank you for coming.",
    "Hi [name], Thank you, for calling us the best in Old Town, Northside. We try", "Thank you, [name] Sir, for coming", "Dear [name], We’re glad our engineer, Vik Sen, could help.", "आपके शब्दों के लिए धन्यवाद।", "धन्यवाद, फिर आइए!", "हमें खुशी है कि विक जी ने मदद की।",
  ]) assert.equal(namelessReply(reply, null), reply);
});
test("a long reply does not hold up the Hub", () => {
  // Five times longer than Google allows, and nothing but what is hard to read: about 60 ms together, and seconds if the time grows faster than the text.
  const start = performance.now(), fill = (text) => text.repeat(Math.ceil(20000 / text.length));
  for (const text of [`${"A".repeat(26)} team`, ...["A", "A.", "A ", " ", "Mr ", "thank, ", "क "].map(fill)]) for (const before of ["", "Thank you for choosing us, "]) namelessReply(before + text, "Asha Rao");
  assert.ok(performance.now() - start < 1000);
});
