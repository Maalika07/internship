from langchain_community.document_loaders import PyPDFLoader
from langchain_community.vectorstores import Chroma
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_experimental.text_splitter import SemanticChunker
from langchain_core.messages import HumanMessage,AIMessage
from langchain_core.prompts import ChatPromptTemplate,PromptTemplate
from langchain_core.output_parsers import StrOutputParser
from langchain_groq import ChatGroq
from langchain_core.tools import create_retriever_tool
import langchainhub as hub
from langchain_community.tools import ArxivQueryRun,WikipediaQueryRun
from langchain_community.utilities import WikipediaAPIWrapper,ArxivAPIWrapper


from typing import Annotated, Sequence, Literal
from typer import prompt
from typing_extensions import TypedDict
from langchain_core.messages import BaseMessage
from IPython.display import Image, display

from langgraph.graph.message import add_messages
from langgraph.graph import END, StateGraph, START
from langgraph.prebuilt import ToolNode
from langgraph.prebuilt import tools_condition
from pydantic import BaseModel, Field
import os
from dotenv import load_dotenv
load_dotenv()
os.environ["GROQ_API_KEY"]=os.getenv("GROQ_API_KEY")


pypdf_loader=PyPDFLoader("D:\\AI_Internship\\data\\Disease_Reference_Guide.pdf")
pypdf_docs=pypdf_loader.load()
embeddings=HuggingFaceEmbeddings(model_name="sentence-transformers/all-MiniLM-L6-v2")
semantic_chunker=SemanticChunker(embeddings=embeddings)
semantic_chunks=semantic_chunker.create_documents([doc.page_content for doc in pypdf_docs])
vectorstore=Chroma.from_documents(documents=semantic_chunks,embedding=embeddings)
retriever=vectorstore.as_retriever()
retriever_diseases=create_retriever_tool(
    retriever,
    "Disease_Reference_Guide",
    "Search and run information about Diseases"
)



pypdf_loader=PyPDFLoader("D:\\AI_Internship\\data\\medical_fields_reference.pdf")
pypdf_docs=pypdf_loader.load()

embeddings=HuggingFaceEmbeddings(model_name="sentence-transformers/all-MiniLM-L6-v2")
semantic_chunker=SemanticChunker(embeddings=embeddings)
semantic_chunks=semantic_chunker.create_documents([doc.page_content for doc in pypdf_docs])


vectorstore=Chroma.from_documents(documents=semantic_chunks,embedding=embeddings)
retriever=vectorstore.as_retriever()

retriever_medical_fields=create_retriever_tool(
    retriever,
    "medical_fields_reference",
    "Search and run information about Medical Fields"
)



pypdf_loader=PyPDFLoader("D:\\AI_Internship\\data\\medicines_reference.pdf")
pypdf_docs=pypdf_loader.load()

embeddings=HuggingFaceEmbeddings(model_name="sentence-transformers/all-MiniLM-L6-v2")
semantic_chunker=SemanticChunker(embeddings=embeddings)
semantic_chunks=semantic_chunker.create_documents([doc.page_content for doc in pypdf_docs])


vectorstore=Chroma.from_documents(documents=semantic_chunks,embedding=embeddings)
retriever=vectorstore.as_retriever()

retriever_medicines=create_retriever_tool(
    retriever,
    "medicines_reference",
    "Search and run information about Medicines"


)

api_wrapper_wiki=WikipediaAPIWrapper(top_k_results=1,doc_content_chars_max=250)
wiki=WikipediaQueryRun(api_wrapper=api_wrapper_wiki)


api_wrapper_arxiv=ArxivAPIWrapper(top_k_results=1,doc_content_chars_max=250)
arxiv=ArxivQueryRun(api_wrapper=api_wrapper_arxiv)





tools=[retriever_diseases,retriever_medical_fields,retriever_medicines,wiki,arxiv]

class AgentState(TypedDict):
    messages: Annotated[Sequence[BaseMessage],add_messages]


def agent(state):
    """
    Invokes the agent model to generate a response based on the current state. Given
    the question, it will decide to retrieve using the retriever tool, or simply end.

    Args:
        state (messages): The current state

    Returns:
        dict: The updated state with the agent response appended to messages
    """
    print("---CALL AGENT---")
    messages=state["messages"]
    model=ChatGroq(model="llama-3.1-8b-instant",api_key=os.getenv("GROQ_API_KEY"))
    model=model.bind_tools(tools)
    response=model.invoke(messages)
    return {"messages":[response]}

def grade_documents(state)->Literal["generate","rewrite"]:
    """
    Determines whether the retrieved documents are relevant to the question.

    Args:
        state (messages): The current state

    Returns:
        str: A decision for whether the documents are relevant or not
    """

    print("---CHECK RELEVANCE---")
    class grade(BaseModel):
        """Binary score for relevance check."""
        binary_score:str=Field(description="Relevance score 'yes' or 'no'")
    
    model=ChatGroq(model="llama-3.1-8b-instant",api_key=os.getenv("GROQ_API_KEY"))
    llm_with_tool=model.with_structured_output(grade)
    prompt = PromptTemplate(
        template="""You are a grader assessing relevance of a retrieved document to a user question. \n 
        Here is the retrieved document: \n\n {context} \n\n
        Here is the user question: {question} \n
        If the document contains keyword(s) or semantic meaning related to the user question, grade it as relevant. \n
        Give a binary score 'yes' or 'no' score to indicate whether the document is relevant to the question.""",
        input_variables=["context", "question"],
    )

    # Chain
    chain=prompt|llm_with_tool

    messages=state["messages"]
    last_message=messages[-1]

    question = messages[0].content
    docs = last_message.content

    scored_result = chain.invoke({"question": question, "context": docs})

    score = scored_result.binary_score

    if score == "yes":
        print("---DECISION: DOCS RELEVANT---")
        return "generate"

    else:
        print("---DECISION: DOCS NOT RELEVANT---")
        print(score)
        return "rewrite"


def generate(state):
    """
    Generate answer

    Args:
        state (messages): The current state

    Returns:
         dict: The updated message
    """
    print("---GENERATE---")
    messages = state["messages"]
    question = messages[0].content
    last_message = messages[-1]

    docs = last_message.content

    # Prompt
    prompt = PromptTemplate(
        template="""You are a helpful medical assistant. Use the following retrieved document to answer the question. \n 
        If the document is not relevant to the question, say you don't know. \n
        Here is the retrieved document: \n\n {context} \n\n
        Here is the user question: {question} \n
        Based on the retrieved document, answer the user question.""",
        input_variables=["context", "question"],
    )

    # LLM
    llm = ChatGroq(model="llama-3.1-8b-instant",api_key=os.getenv("GROQ_API_KEY"))

    # Post-processing
    def format_docs(docs):
        return "\n\n".join(doc.page_content for doc in docs)

    # Chain
    rag_chain = prompt | llm | StrOutputParser()

    # Run
    response = rag_chain.invoke({"context": docs, "question": question})
    return {"messages": [response]}


def rewrite(state):
    """
    Transform the query to produce a better question.

    Args:
        state (messages): The current state

    Returns:
        dict: The updated state with re-phrased question
    """

    print("---TRANSFORM QUERY---")
    messages = state["messages"]
    question = messages[0].content

    msg = [
        HumanMessage(
            content=f""" \n 
    Look at the input and try to reason about the underlying semantic intent / meaning. \n 
    Here is the initial question:
    \n ------- \n
    {question} 
    \n ------- \n
    Formulate an improved question: """,
        )
    ]

    # Grader
    model = ChatGroq(model="qwen-qwq-32b")
    response = model.invoke(msg)
    return {"messages": [response]}




workflow = StateGraph(AgentState)


workflow.add_node("agent", agent)  
retrieve = ToolNode([retriever_diseases,retriever_medical_fields,retriever_medicines])
workflow.add_node("retrieve", retrieve)  
workflow.add_node("rewrite", rewrite) 
workflow.add_node(
    "generate", generate
)  # Generating a response after we know the documents are relevant
# Call agent node to decide to retrieve or not
workflow.add_edge(START, "agent")

# Decide whether to retrieve
workflow.add_conditional_edges(
    "agent",
    # Assess agent decision
    tools_condition,
    {
        # Translate the condition outputs to nodes in our graph
        "tools": "retrieve",
        END: END,
    },
)


workflow.add_conditional_edges(
    "retrieve",

    grade_documents,
)
workflow.add_edge("generate", END)
workflow.add_edge("rewrite", "agent")


graph = workflow.compile()
img_data = graph.get_graph(xray=True).draw_mermaid_png()
with open("graph.png", "wb") as f:
    f.write(img_data)

import subprocess
subprocess.Popen(["start", "graph.png"], shell=True)




result = graph.invoke({"messages": "What is Lung Cancer"})
print("\n--- FINAL ANSWER ---")
print(result["messages"][-1])
