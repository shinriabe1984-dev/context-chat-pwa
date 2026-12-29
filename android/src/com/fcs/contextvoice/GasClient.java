package com.fcs.contextvoice;
import org.json.*;
import java.net.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.time.Instant;

final class GasClient {
 final String url,token;
 GasClient(String u,String t){if(!validUrl(u)||t.isEmpty())throw new IllegalArgumentException("GAS設定不正");url=u;token=t;}
 static boolean validUrl(String u){try{URL x=new URL(u);return "https".equals(x.getProtocol())&&"script.google.com".equals(x.getHost())&&x.getPort()==-1&&x.getUserInfo()==null&&x.getPath().matches("/(?:a/[^/]+/)?macros/s/[^/]+/exec")&&x.getQuery()==null&&x.getRef()==null;}catch(Exception e){return false;}}
 JSONObject call(String action,JSONObject payload)throws Exception {
   JSONObject body=new JSONObject(payload.toString());body.put("action",action);body.put("token",token);
   HttpURLConnection c=(HttpURLConnection)new URL(url).openConnection();c.setInstanceFollowRedirects(false);
   c.setConnectTimeout(15000);c.setReadTimeout(90000);c.setRequestMethod("POST");c.setDoOutput(true);c.setRequestProperty("Content-Type","text/plain;charset=utf-8");
   byte[] bytes=body.toString().getBytes(StandardCharsets.UTF_8); c.setFixedLengthStreamingMode(bytes.length);
   try {
      try(OutputStream s=c.getOutputStream()){s.write(bytes);}
      int code=c.getResponseCode();
      // GAS returns a short-lived Google content URL. Only GET, never resend credentials.
      if(code==301||code==302||code==303){URL next=new URL(c.getHeaderField("Location"));if(!next.getProtocol().equals("https")||!next.getHost().equals("script.googleusercontent.com")||next.getUserInfo()!=null)throw new IOException("Unexpected redirect"); c.disconnect();c=(HttpURLConnection)next.openConnection();c.setInstanceFollowRedirects(false);c.setConnectTimeout(15000);c.setReadTimeout(90000);code=c.getResponseCode();}
      if(code<200||code>=300)throw new IOException("GAS HTTP "+code);
      ByteArrayOutputStream result=new ByteArrayOutputStream();try(InputStream in=c.getInputStream()){byte[] buf=new byte[4096];int n;while((n=in.read(buf))!=-1){result.write(buf,0,n);if(result.size()>2_000_000)throw new IOException("Response too large");}}
      JSONObject json=new JSONObject(result.toString("UTF-8"));if(!json.optBoolean("ok"))throw new IOException("GAS rejected request");return json;
   }finally{c.disconnect();}
 }
 static JSONObject log(String thread,String id,String role,String text,String model)throws JSONException{return new JSONObject().put("id",id).put("threadId",thread).put("threadTitle","音声会話").put("role",role).put("text",text).put("ts",Instant.now().toString()).put("model",model).put("source","pwa_chat");}
 static JSONObject replyPayload(String thread,String title,String message,JSONArray history,String context,String id,boolean useContext)throws JSONException {
   // The existing quality route is reused. Do not use OpenAI or add providers.
   String prompt=message+"\n\n【アプリの回答方針】直近の会話と記憶を参照し、音声向けに短く日本語で答える。記憶にない事実を作らない。不明な点は明示する。";
   return new JSONObject().put("provider","gemini").put("contextText",context).put("mode","quality").put("newsQuery","").put("threadId",thread).put("threadTitle",title).put("messages",history).put("userMessage",new JSONObject().put("id",id).put("role","user").put("text",prompt).put("ts",Instant.now().toString())).put("useContext",useContext).put("persistLog",false).put("modelOverride","").put("maxContextChars",30000).put("source","pwa_chat");
 }
 JSONObject reply(String thread,String title,String message,JSONArray history,String context,String id,boolean useContext)throws Exception{return call("fastChatV1",replyPayload(thread,title,message,history,context,id,useContext));}
}
