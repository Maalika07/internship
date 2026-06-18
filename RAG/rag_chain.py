import os
from dotenv import load_dotenv
load_dotenv()
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_community.vectorstores import PGVector
from langchain_groq import ChatGroq
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from langchain_core.output_parsers import StrOutputParser
from langchain_core.runnables import RunnablePassthrough, RunnableLambda
from langchain_core.runnables.history import RunnableWithMessageHistory
from langchain_core.chat_history import InMemoryChatMessageHistory

CONNECTION_STRING="postgresql+psycopg2://postgres:postgres@localhost:5432/vectordb"
COLLECTION_NAME="disease_reference_guide"


embeddings=HuggingFaceEmbeddings(
    model_name="sentence-transformers/all-MiniLM-L6-v2",
    encode_kwargs={"batch_size": 8},
)


vectorstore=PGVector(
    connection_string=CONNECTION_STRING,
    collection_name=COLLECTION_NAME,
    embedding_function=embeddings,
)
retriever=vectorstore.as_retriever(search_type="similarity", search_kwargs={"k": 3})


os.environ["GROQ_API_KEY"]=os.getenv("GROQ_API_KEY")
llm=ChatGroq(model="llama-3.1-8b-instant",api_key=os.getenv("GROQ_API_KEY"))


def format_doc(docs):
    return "\n".join(doc.page_content for doc in docs)


prompt=ChatPromptTemplate.from_template(
    """You are a helpful assistant that provides information about diseases based on the following retrieved documents.
Context:{context}

Question:{question}"""
)
rag_chain=(
    {"context": retriever | format_doc, "question": RunnablePassthrough()}
    | prompt
    | llm
    | StrOutputParser()
)


context_prompt = (
    "Given a chat history and the latest user question "
    "which might reference context in the chat history, "
    "formulate a standalone question which can be understood "
    "without the chat history. Do NOT answer the question, "
    "just reformulate it if needed and otherwise return it as is."
)
contextualize_prompt=ChatPromptTemplate.from_messages([
    ("system",context_prompt),
    MessagesPlaceholder("chat_history"),
    ("human","{input}"),
])

def get_context(inputs):
    if inputs.get("chat_history"):
        rewrite_chain=contextualize_prompt | llm | StrOutputParser()
        question=rewrite_chain.invoke(inputs)
    else:
        question=inputs["input"]
    docs=retriever.invoke(question)
    return format_doc(docs)

qa_prompt=ChatPromptTemplate.from_messages([
    ("system", "You are a helpful assistant about diseases. Answer using the context below.\n\nContext: {context}"),
    MessagesPlaceholder("chat_history"),
    ("human","{input}"),
])

conversation_chain=(
    RunnablePassthrough.assign(context=RunnableLambda(get_context))
    | qa_prompt
    | llm
    | StrOutputParser()
)

store={}
def get_session_history(session_id):
    if session_id not in store:
        store[session_id]=InMemoryChatMessageHistory()
    return store[session_id]

conversational_rag_chain=RunnableWithMessageHistory(
    conversation_chain,
    get_session_history,
    input_messages_key="input",
    history_messages_key="chat_history",
)

